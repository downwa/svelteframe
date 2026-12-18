import { json } from '@sveltejs/kit';
import { readFile } from 'fs/promises';
import { join, dirname } from 'path';
import type { RequestHandler } from './$types';
import * as svelte from 'svelte/compiler';
import { generateStableId, getWrapperSignature } from '$routes/svelteframe/lib/server/stable-id';
import { revertToLatestBackup } from '$routes/svelteframe/lib/server/file-utils';
import { parse } from '@typescript-eslint/parser';
import { walk as estreeWalk } from 'estree-walker';
import { generate } from 'astring';

const LOGIC_TYPES = ['IfBlock', 'EachBlock', 'AwaitBlock', 'KeyBlock', 'SnippetBlock'];
const SPECIAL_TAGS = ['svelte:component', 'svelte:element', 'svelte:window', 'svelte:body', 'svelte:head', 'svelte:options', 'svelte:fragment'];

function nodeToValue(node: any): any {
    if (!node) return null;
    switch (node.type) {
        case 'Literal': return node.value;
        case 'ObjectExpression':
            const obj: Record<string, any> = {};
            for (const prop of node.properties) {
                if (prop.type === 'Property') {
                    const key = prop.key.name || prop.key.value;
                    obj[key] = nodeToValue(prop.value);
                }
            }
            return obj;
        case 'ArrayExpression': return node.elements.map(nodeToValue);
        default: try { return generate(node); } catch { return null; }
    }
}

function hasLogicDescendants(node: any): boolean {
    if (!node.children || node.children.length === 0) return false;
    for (const child of node.children) {
        if (LOGIC_TYPES.includes(child.type) || SPECIAL_TAGS.includes(child.type) || child.type === 'InlineComponent') return true;
        if (child.type === 'Element' && child.attributes) {
            const hasEventHandlers = child.attributes.some((attr: any) =>
                attr.type === 'EventHandler' || (attr.name && attr.name.startsWith('on:'))
            );
            if (hasEventHandlers) return true;
        }
        if (child.type === 'Element' && hasLogicDescendants(child)) return true;
    }
    return false;
}

/**
 * Resolve a component import path to a file path relative to project root.
 * e.g. "$lib/components/TeamMemberCard.svelte" → "src/lib/components/TeamMemberCard.svelte"
 */
function resolveComponentPath(importSource: string, currentFilePath: string): string {
    // Handle $lib alias
    let resolved = importSource
        .replace(/^\$lib\//, 'src/lib/')
        .replace(/^\$routes\//, 'src/routes/');

    // Handle relative imports
    if (resolved.startsWith('.')) {
        const currentDir = dirname(currentFilePath);
        resolved = join(currentDir, resolved).replace(/\\/g, '/');
    }

    // Ensure it doesn't start with /
    if (resolved.startsWith('/')) resolved = resolved.substring(1);

    return resolved;
}

/**
 * Recursively analyze a Svelte file and return its segment tree.
 * 
 * @param filePath - Relative path like "src/lib/components/Foo.svelte"
 * @param maxDepth - Maximum recursion depth for component resolution  
 * @param currentDepth - Current recursion depth
 * @param visitedFiles - Set of already-visited files to prevent circular recursion
 */
async function analyzeFile(
    filePath: string,
    maxDepth: number = 5,
    currentDepth: number = 0,
    visitedFiles: Set<string> = new Set()
): Promise<any> {
    // Prevent circular recursion
    if (visitedFiles.has(filePath)) {
        return { segments: [], imports: [], props: [], unmanagedScript: '', style: '', circular: true };
    }
    visitedFiles.add(filePath);

    const content = await readFile(join(process.cwd(), filePath), 'utf-8');
    const ast = svelte.parse(content);

    // --- 1. Parse Script ---
    const imports: any[] = [];
    const props: any[] = [];
    let unmanagedScript = '';

    // Build a map of component name → resolved file path
    const componentMap: Record<string, string> = {};

    if (ast.instance) {
        const scriptContent = content.substring(ast.instance.content.start, ast.instance.content.end);
        const scriptAst = parse(scriptContent, { ecmaVersion: 'latest', sourceType: 'module', range: true });
        const managedIndices: { start: number; end: number }[] = [];

        estreeWalk(scriptAst as any, {
            enter(node: any, parent: any) {
                if (node.type === 'ImportDeclaration') {
                    const specifiers = node.specifiers.map((s: any) => ({ name: s.local.name, type: s.type }));
                    imports.push({
                        specifiers,
                        source: node.source.value,
                        kind: node.importKind || 'value'
                    });

                    // Track component imports for recursive resolution
                    if (node.source.value.endsWith('.svelte')) {
                        const resolvedPath = resolveComponentPath(node.source.value, filePath);
                        for (const spec of specifiers) {
                            componentMap[spec.name] = resolvedPath;
                        }
                    }

                    managedIndices.push({ start: node.range[0], end: node.range[1] });
                } else if (node.type === 'VariableDeclaration' && node.kind === 'const' && (parent?.type === 'Program' || parent?.type === 'ExportNamedDeclaration')) {
                    const isExported = parent?.type === 'ExportNamedDeclaration';
                    for (const dec of node.declarations) {
                        if (dec.id.type === 'Identifier') {
                            props.push({
                                name: dec.id.name,
                                value: nodeToValue(dec.init) !== null ? JSON.stringify(nodeToValue(dec.init), null, 2) : 'null',
                                typeAnnotation: dec.id.typeAnnotation ? scriptContent.substring(dec.id.typeAnnotation.range[0], dec.id.typeAnnotation.range[1]).replace(/^:\s*/, '').trim() : '',
                                exported: isExported
                            });
                        }
                    }
                    const rangeNode = isExported ? parent : node;
                    managedIndices.push({ start: rangeNode.range[0], end: rangeNode.range[1] });
                }
            }
        });

        managedIndices.sort((a, b) => a.start - b.start);
        let lastPos = 0;
        for (const range of managedIndices) {
            unmanagedScript += scriptContent.substring(lastPos, range.start);
            lastPos = range.end;
        }
        unmanagedScript += scriptContent.substring(lastPos);
        unmanagedScript = unmanagedScript.trim();
    }

    const style = ast.css ? content.substring(ast.css.content.start, ast.css.content.end) : '';

    // --- Recursive Segment Builder ---
    async function processNodes(nodes: any[], depth: number, wrapperChain: any[]): Promise<any[]> {
        const results: any[] = [];

        for (let index = 0; index < nodes.length; index++) {
            const node = nodes[index];
            let discriminator = node.name || node.type;
            if (node.type === 'Text') discriminator = 'text';

            const id = generateStableId(filePath, wrapperChain, index, discriminator);
            const rawContent = content.substring(node.start, node.end);

            const baseNode = {
                id,
                start: node.start,
                end: node.end,
                depth,
                sourceFile: filePath,
                content: rawContent
            };

            let segment: any = null;

            if (node.type === 'Element' || node.type === 'InlineComponent' || node.type === 'Slot' || node.type === 'Title') {
                const isComponent = node.type === 'InlineComponent';
                const hasEvents = node.attributes && node.attributes.some((attr: any) => attr.type === 'EventHandler' || (attr.name && attr.name.startsWith('on:')));
                const isInteractive = node.name && ['button', 'a', 'input', 'select', 'textarea', 'label'].includes(node.name.toLowerCase());
                const isComplex = hasLogicDescendants(node);

                const nodeProps: Record<string, any> = {};
                if (node.attributes) {
                    node.attributes.forEach((attr: any) => {
                        if (attr.type === 'Attribute') {
                            let val;
                            if (attr.value === true) {
                                val = true;
                            } else if (Array.isArray(attr.value)) {
                                // Reconstruct value from source to preserve {variables}
                                val = attr.value.map((v: any) => content.substring(v.start, v.end)).join('');
                            } else {
                                val = '{...}';
                            }
                            nodeProps[attr.name] = val;
                        }
                    });
                }

                const resolvedPath = isComponent ? (componentMap[node.name] || null) : null;

                segment = {
                    ...baseNode,
                    type: isComponent ? 'component' : ((isComplex || isInteractive || hasEvents) ? 'container' : 'html'),
                    tagName: node.name || 'div',
                    preview: `<${node.name}...>`,
                    props: nodeProps,
                    isInteractive,
                    hasEventHandlers: hasEvents,
                    resolvedPath,
                    expanded: false
                };

                // Process children
                let children: any[] = [];

                if (isComponent && resolvedPath && currentDepth < maxDepth) {
                    // Recursively resolve component's internal structure
                    try {
                        const componentAnalysis = await analyzeFile(resolvedPath, maxDepth, currentDepth + 1, visitedFiles);
                        children = componentAnalysis.segments || [];
                    } catch (e: any) {
                        console.warn(`[analyze] Could not resolve component ${node.name} at ${resolvedPath}:`, e.message);
                        children = [];
                    }
                }

                // Also process slot content (children in current file)
                if (node.children && node.children.length > 0) {
                    const slotChildren = await processNodes(node.children, depth + 1, [...wrapperChain, { node, index }]);
                    // For components: resolved children come first, then slot content
                    if (isComponent && children.length > 0) {
                        segment.slotChildren = slotChildren; // Keep separately
                    } else {
                        children = slotChildren;
                    }
                }

                segment.children = children.length > 0 ? children : null;

            } else if (node.type === 'Text') {
                const isWhitespace = !node.data.trim();
                segment = {
                    ...baseNode,
                    type: 'html',
                    subtype: 'text',
                    tagName: 'Text',
                    preview: isWhitespace ? ' ' : (node.data.length > 30 ? node.data.substring(0, 30) + '...' : node.data),
                    hidden: isWhitespace
                };
            } else if (node.type === 'Comment') {
                segment = {
                    ...baseNode,
                    type: 'comment',
                    tagName: 'Comment',
                    preview: '<!-- ... -->',
                    hidden: true
                };
            } else if (LOGIC_TYPES.includes(node.type) || SPECIAL_TAGS.includes(node.type)) {
                let name = node.type;
                if (node.type === 'IfBlock') name = '{#if ...}';
                if (node.type === 'EachBlock') name = '{#each ...}';

                segment = {
                    ...baseNode,
                    type: 'logic',
                    subtype: node.type,
                    tagName: name,
                    preview: name
                };

                const logicChildren: any[] = [];
                const nextChain = [...wrapperChain, { node, index }];

                if (node.children) {
                    logicChildren.push(...await processNodes(node.children, depth + 1, nextChain));
                }
                if (node.else) {
                    logicChildren.push(...await processNodes(node.else.children, depth + 1, nextChain));
                }

                segment.children = logicChildren.length > 0 ? logicChildren : null;
            }

            if (segment) {
                results.push(segment);
            }
        }

        return results;
    }

    const segments = await processNodes(ast.html.children, 0, []);

    return {
        success: true,
        filePath,
        imports,
        props,
        unmanagedScript,
        style,
        segments,
        template: segments
    };
}

export const POST: RequestHandler = async ({ request, locals }: any) => {
    let filePath: string | undefined;
    let resolvedMaxDepth = 5;
    try {
        const body = await request.json();
        filePath = body.filePath;
        const { maxDepth } = body;

        if (!filePath) {
            return json({ success: false, error: 'filePath is required' }, { status: 400 });
        }

        const userPrefs = locals.user?.preferences;
        resolvedMaxDepth = maxDepth ?? userPrefs?.parsingDepth ?? 5;

        const result = await analyzeFile(filePath, resolvedMaxDepth);
        return json(result);

    } catch (e: any) {
        console.error('Error analyzing component:', e);
        // If a recent save corrupted the file, restore its pre-save
        // backup and retry once, flagging the revert for a user toast.
        if (filePath) {
            const backup = await revertToLatestBackup(join(process.cwd(), filePath));
            if (backup) {
                console.error(`[analyze] Reverted ${filePath} to backup ${backup} after parse failure.`);
                try {
                    const result = await analyzeFile(filePath, resolvedMaxDepth);
                    return json({ ...result, reverted: { filePath, backup, error: e.message } });
                } catch (retryError: any) {
                    console.error('Error analyzing component after revert:', retryError);
                }
            }
        }
        return json({ success: false, error: e.message }, { status: 500 });
    }
};
