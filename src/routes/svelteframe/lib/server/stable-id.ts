import { createHash } from 'crypto';

/**
 * Build a wrapper chain signature from an array of wrapper tag/syntax strings.
 * 
 * Example wrapperChain: ["<main>", "{#if svelteCondition}", "{#if secondCondition}"]
 * 
 * For AST nodes, we extract the structural signature:
 * - Element: `<tagname>` or `<tagname#id>` if it has a static id attribute
 * - InlineComponent: `<ComponentName>`
 * - IfBlock: `{#if}`
 * - EachBlock: `{#each}`
 * - AwaitBlock: `{#await}`
 * - KeyBlock: `{#key}`
 * - Slot: `<slot>`
 * - Other: the node type
 */
export function getWrapperSignature(node: any): string {
    if (!node) return '';

    switch (node.type) {
        case 'Element':
        case 'Title': {
            let sig = `<${node.name}>`;
            // Include static id attribute for better stability
            const idAttr = node.attributes?.find((a: any) => a.name === 'id');
            if (idAttr && idAttr.value && idAttr.value.length === 1 && idAttr.value[0].type === 'Text') {
                sig = `<${node.name}#${idAttr.value[0].data}>`;
            }
            return sig;
        }
        case 'InlineComponent':
            return `<${node.name}>`;
        case 'Slot':
            return '<slot>';
        case 'IfBlock':
            return '{#if}';
        case 'EachBlock':
            return '{#each}';
        case 'AwaitBlock':
            return '{#await}';
        case 'KeyBlock':
            return '{#key}';
        case 'SnippetBlock':
            return '{#snippet}';
        default:
            if (node.type?.startsWith('svelte:')) return `<${node.type}>`;
            return node.type || '';
    }
}

/**
 * Generate a stable ID for a segment.
 * 
 * @param filePath - Source file path (e.g. "src/lib/components/BoardOfDirectors.svelte")
 * @param wrapperChain - Array of AST nodes wrapping this segment (parents)
 * @param siblingIndex - Position among siblings at this level
 * @param discriminator - Optional extra differentiator (e.g. node tag name)
 * @returns 32-character hex MD5 hash
 */
export function generateStableId(filePath: string, wrapperChain: any[], siblingIndex: number, discriminator = ''): string {
    // Chain entries are { node, index } so repeated subtrees (e.g. the
    // h2 inside each of several sibling <a class="card"> elements) get
    // distinct IDs; tag names alone collide. Plain nodes/strings are
    // still accepted for compatibility.
    const chainSignature = wrapperChain.map(entry => {
        if (typeof entry === 'string') return entry; // Already a string signature
        if (entry && entry.node) return `${getWrapperSignature(entry.node)}@${entry.index}`;
        return getWrapperSignature(entry);
    }).join('|');

    const input = `${filePath}::${chainSignature}::${siblingIndex}::${discriminator}`;
    return createHash('md5').update(input).digest('hex');
}
