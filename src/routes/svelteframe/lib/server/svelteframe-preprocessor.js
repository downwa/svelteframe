/**
 * SvelteFrame Preprocessor
 * 
 * Injects `data-sp-id` attributes on HTML elements at compile time.
 * Uses the same stable ID logic as the analyze API so IDs match.
 * 
 * This is a plain .js file because svelte.config.js is loaded by Node.js
 * directly (not through Vite's transform pipeline), so it can't use .ts.
 */

import { createHash } from 'crypto';
import * as svelte from 'svelte/compiler';

function getWrapperSig(node) {
    if (!node) return '';
    switch (node.type) {
        case 'Element':
        case 'Title': {
            let sig = `<${node.name}>`;
            const idAttr = node.attributes?.find((a) => a.name === 'id');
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

function makeStableId(filePath, wrapperChain, siblingIndex, discriminator = '') {
    const chainSig = wrapperChain.map((n) => typeof n === 'string' ? n : getWrapperSig(n)).join('|');
    const input = `${filePath}::${chainSig}::${siblingIndex}::${discriminator}`;
    return createHash('md5').update(input).digest('hex');
}

/**
 * Create the SvelteFrame preprocessor.
 *
 * @param {object} [opts]
 * @param {boolean} [opts.enabled] - When false, no attributes are injected.
 *   The editor attributes (data-sp-id / data-sp-file) are only needed while
 *   editing in a dev environment, so production builds disable them (see
 *   svelte.config.js). Defaults to true for direct/tooling use.
 */
export function svelteframePreprocess(opts) {
    const enabled = opts?.enabled !== false;
    return {
        markup({ content, filename }) {
            if (!enabled) return { code: content };
            if (!filename) return { code: content };

            // Only process files under src/ (skip node_modules, etc.)
            if (!filename.includes('/src/') && !filename.includes('\\src\\')) {
                return { code: content };
            }

            // Derive a relative filePath similar to what the analyze API uses
            // Use lastIndexOf to find the project's src/ dir, not a parent workspace src/
            let filePath = filename;
            const normalized = filename.replace(/\\/g, '/');
            const srcIdx = normalized.lastIndexOf('/src/');
            if (srcIdx >= 0) {
                filePath = normalized.substring(srcIdx + 1); // "src/lib/..."
            }

            let ast;
            try {
                ast = svelte.parse(content);
            } catch {
                return { code: content };
            }

            if (!ast.html || !ast.html.children) {
                return { code: content };
            }

            const replacements = [];

            function walkNodes(nodes, wrapperChain) {
                nodes.forEach((node, index) => {
                    const discriminator = node.name || node.type;

                    if (node.type === 'Element') {
                        // Skip elements that already have a data-sp-id attribute (e.g. ComponentWrapper)
                        const hasExistingSpId = node.attributes?.some((a) => a.name === 'data-sp-id');
                        if (!hasExistingSpId) {
                            const id = makeStableId(filePath, wrapperChain, index, discriminator);
                            const tagStart = node.start;
                            const tagNameEnd = tagStart + 1 + node.name.length;

                            replacements.push({
                                start: tagNameEnd,
                                end: tagNameEnd,
                                insert: ` data-sp-id="${id}" data-sp-file="${filePath}"`
                            });
                        }

                        if (node.children) {
                            walkNodes(node.children, [...wrapperChain, node]);
                        }
                    } else if (node.type === 'InlineComponent') {
                        if (node.children) {
                            walkNodes(node.children, [...wrapperChain, node]);
                        }
                    } else if (['IfBlock', 'EachBlock', 'AwaitBlock', 'KeyBlock', 'SnippetBlock'].includes(node.type)) {
                        const nextChain = [...wrapperChain, node];
                        if (node.children) walkNodes(node.children, nextChain);
                        if (node.else?.children) walkNodes(node.else.children, nextChain);
                        if (node.pending?.children) walkNodes(node.pending.children, nextChain);
                        if (node.then?.children) walkNodes(node.then.children, nextChain);
                        if (node.catch?.children) walkNodes(node.catch.children, nextChain);
                    }
                });
            }

            walkNodes(ast.html.children, []);

            if (replacements.length === 0) {
                return { code: content };
            }

            replacements.sort((a, b) => b.start - a.start);

            let result = content;
            for (const rep of replacements) {
                result = result.substring(0, rep.start) + rep.insert + result.substring(rep.end);
            }

            return { code: result };
        }
    };
}
