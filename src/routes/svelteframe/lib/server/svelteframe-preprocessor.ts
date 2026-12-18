/**
 * SvelteFrame Preprocessor
 * 
 * Injects `data-sp-id` attributes on HTML elements at compile time.
 * Uses the same `generateStableId` logic as the analyze API so IDs match.
 * 
 * This preprocessor parses the markup section of each .svelte file using
 * the Svelte compiler's parse() function, walks the AST, and injects
 * data-sp-id and data-sp-file attributes into opening tags.
 * 
 * Works seamlessly with Vite dev mode (HMR) since Svelte preprocessors
 * run during Vite's transform pipeline.
 */

import { createHash } from 'crypto';
import * as svelte from 'svelte/compiler';

// Inline the stable-id logic here to avoid import issues in preprocessor context.
// Must stay in sync with stable-id.ts!
function getWrapperSig(node: any): string {
    if (!node) return '';
    switch (node.type) {
        case 'Element':
        case 'Title': {
            let sig = `<${node.name}>`;
            const idAttr = node.attributes?.find((a: any) => a.name === 'id');
            if (idAttr && idAttr.value && idAttr.value.length === 1 && idAttr.value[0].type === 'Text') {
                sig = `<${node.name}#${idAttr.value[0].data}>`;
            }
            return sig;
        }
        case 'InlineComponent': return `<${node.name}>`;
        case 'Slot': return '<slot>';
        case 'IfBlock': return '{#if}';
        case 'EachBlock': return '{#each}';
        case 'AwaitBlock': return '{#await}';
        case 'KeyBlock': return '{#key}';
        case 'SnippetBlock': return '{#snippet}';
        default:
            if (node.type?.startsWith('svelte:')) return `<${node.type}>`;
            return node.type || '';
    }
}

function makeStableId(filePath: string, wrapperChain: any[], siblingIndex: number, discriminator = ''): string {
    const chainSig = wrapperChain.map((entry: any) => {
        if (typeof entry === 'string') return entry;
        if (entry && entry.node) return `${getWrapperSig(entry.node)}@${entry.index}`;
        return getWrapperSig(entry);
    }).join('|');
    const input = `${filePath}::${chainSig}::${siblingIndex}::${discriminator}`;
    return createHash('md5').update(input).digest('hex');
}

interface Replacement {
    start: number;
    end: number;
    insert: string;
}

/**
 * Create the SvelteFrame preprocessor.
 * @param opts - Options. `enabled: false` disables attribute injection (production builds; see svelte.config.js).
 */
export function svelteframePreprocess(opts?: { enabled?: boolean }) {
    const enabled = opts?.enabled !== false;
    return {
        markup({ content, filename }: { content: string; filename?: string }) {
            if (!enabled) return { code: content };
            if (!filename) return { code: content };

            // Only process files under src/ (skip node_modules, etc.)
            if (!filename.includes('/src/') && !filename.includes('\\src\\')) {
                return { code: content };
            }

            // Derive a relative filePath similar to what the analyze API uses
            // e.g. "src/lib/components/BoardOfDirectors.svelte"
            let filePath = filename;
            const normalized = filename.replace(/\\/g, '/');
            const srcIdx = normalized.lastIndexOf('/src/');
            if (srcIdx >= 0) {
                filePath = normalized.substring(srcIdx + 1); // "src/..."
            }

            let ast: any;
            try {
                ast = svelte.parse(content);
            } catch {
                // If parsing fails, skip preprocessing
                return { code: content };
            }

            if (!ast.html || !ast.html.children) {
                return { code: content };
            }

            const replacements: Replacement[] = [];

            function walkNodes(nodes: any[], wrapperChain: any[]) {
                nodes.forEach((node, index) => {
                    const discriminator = node.name || node.type;

                    if (node.type === 'Element') {
                        // Skip elements that already have a data-sp-id attribute (e.g. ComponentWrapper)
                        const hasExistingSpId = node.attributes?.some((a: any) => a.name === 'data-sp-id');
                        if (!hasExistingSpId) {
                            const id = makeStableId(filePath, wrapperChain, index, discriminator);

                            // Find the end of the opening tag's tag name to insert attribute
                            // The opening tag starts at node.start: `<tagname ...>`
                            // We need to insert after the tag name
                            const tagStart = node.start;
                            const tagNameEnd = tagStart + 1 + node.name.length; // `<` + tagName

                            // Insert data-sp-id and data-sp-file attributes
                            replacements.push({
                                start: tagNameEnd,
                                end: tagNameEnd,
                                insert: ` data-sp-id="${id}" data-sp-file="${filePath}"`
                            });
                        }

                        // Recurse into children
                        if (node.children) {
                            walkNodes(node.children, [...wrapperChain, { node, index }]);
                        }
                    } else if (node.type === 'InlineComponent') {
                        // Components: We can't add attributes that will be passed through to DOM
                        // Components already get wrapped by ComponentWrapper in the editor.
                        // But we CAN generate the ID for index consistency.
                        // Recurse into children (slot content)
                        if (node.children) {
                            walkNodes(node.children, [...wrapperChain, { node, index }]);
                        }
                    } else if (node.type === 'IfBlock' || node.type === 'EachBlock' ||
                        node.type === 'AwaitBlock' || node.type === 'KeyBlock' ||
                        node.type === 'SnippetBlock') {
                        // Logic blocks: not DOM elements, just recurse into children
                        const nextChain = [...wrapperChain, { node, index }];
                        if (node.children) {
                            walkNodes(node.children, nextChain);
                        }
                        if (node.else) {
                            if (node.else.children) {
                                walkNodes(node.else.children, nextChain);
                            }
                        }
                        // EachBlock has 'pending', 'then', 'catch' for AwaitBlock
                        if (node.pending?.children) walkNodes(node.pending.children, nextChain);
                        if (node.then?.children) walkNodes(node.then.children, nextChain);
                        if (node.catch?.children) walkNodes(node.catch.children, nextChain);
                    }
                    // Text, Comment nodes: skip (no DOM element to annotate)
                });
            }

            walkNodes(ast.html.children, []);

            if (replacements.length === 0) {
                return { code: content };
            }

            // Apply replacements in reverse order to preserve positions
            replacements.sort((a, b) => b.start - a.start);

            let result = content;
            for (const rep of replacements) {
                result = result.substring(0, rep.start) + rep.insert + result.substring(rep.end);
            }

            return { code: result };
        }
    };
}
