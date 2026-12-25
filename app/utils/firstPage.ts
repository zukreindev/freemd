import type { SyntaxNode } from '@lezer/common';
import { GFM, parser } from '@lezer/markdown';

// more of the narrowest letter in the smallest size than an A4 page without margins holds
const PAGE_LETTERS = 24_000;
const LETTER = /[\p{L}\p{N}]/gu;
const FRONT_MATTER = /^---\n[\s\S]*?\n---[ \t]*(?:\n|$)/;
const LINK_TARGET = /\](?:\([^)\n]*\)|\[[^\]\n]*\])/g;
const DEFINITION = 'LinkReference';

const markdown = parser.configure(GFM);

const readBlockNodes = (text: string) => {
    const nodes: SyntaxNode[] = [];

    for (let node = markdown.parse(text).topNode.firstChild; node; node = node.nextSibling) {
        nodes.push(node);
    }

    return nodes;
};

// whole blocks only, a table takes its widths and a list its gaps from all of its lines
export const firstPageText = (text: string) => {
    if (text.length <= PAGE_LETTERS) return text;

    const start = FRONT_MATTER.exec(text)?.[0].length ?? 0;
    const body = text.slice(start);
    const nodes = readBlockNodes(body);
    const sourceOf = ({ from, to }: SyntaxNode) => body.slice(from, to);
    let letters = 0;

    const last = nodes.findIndex((node) => {
        if (node.name === DEFINITION) return false;

        letters += sourceOf(node).replaceAll(LINK_TARGET, '').match(LETTER)?.length ?? 0;

        return letters > PAGE_LETTERS;
    });

    if (last < 0) return text;

    // the first page may use links that are defined below it
    const definitions = nodes.slice(last + 1).filter(({ name }) => name === DEFINITION);

    return [text.slice(0, start + nodes[last]!.to), ...definitions.map(sourceOf)].join('\n\n');
};
