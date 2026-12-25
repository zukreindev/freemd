import { EditorState } from '@codemirror/state';
import type { SyntaxNode } from '@lezer/common';
import { markdownLanguage, parsedTree } from './blocks';

const WORD = /[\p{L}\p{N}\p{M}]+(?:[-'’][\p{L}\p{N}\p{M}]+)*/gu;
const HEADING = /^(?:ATX|Setext)Heading(\d)$/;
const MARK = /Mark(?:er)?$/;
const NOT_COUNTED = ['Frontmatter', 'FencedCode', 'CodeBlock', 'URL'];

export interface Heading {
    level: number;
    text: string;
    pos: number;
}

export interface Stats {
    words: number;
    headings: Heading[];
    active: number | null;
}

const headingText = (source: string, heading: SyntaxNode) => {
    let text = '';
    let position = heading.from;

    heading.cursor().iterate(({ name, from, to, node }) => {
        const isDestination = /^(?:URL|LinkTitle)$/.test(name) && node.parent!.name === 'Link';

        if (!MARK.test(name) && !isDestination) return;

        text += source.slice(position, from);
        position = to;
    });

    return `${text}${source.slice(position, heading.to)}`.replaceAll(/\s+/g, ' ').trim();
};

export const readStats = (state: EditorState): Stats => {
    const source = state.doc.toString();
    const headings: Heading[] = [];
    let counted = '';
    let position = 0;

    parsedTree(state, source.length).iterate({
        enter: (cursor) => {
            const { name, from, to } = cursor;
            const level = HEADING.exec(name)?.[1];

            if (level) {
                const text = headingText(source, cursor.node);

                if (text) headings.push({ level: Number(level), text, pos: from });
            } else if (MARK.test(name) || NOT_COUNTED.includes(name)) {
                // without its marks a word that is bold in part is one word
                counted += source.slice(position, from);
                position = to;

                return false;
            }
        },
    });

    const active = headings.findLastIndex(({ pos }) => pos <= state.selection.main.head);

    return {
        words: `${counted}${source.slice(position)}`.match(WORD)?.length ?? 0,
        headings,
        active: active < 0 ? null : active,
    };
};

export const firstHeadingOf = (text: string) => {
    const state = EditorState.create({ doc: text, extensions: markdownLanguage });

    return readStats(state).headings[0]?.text ?? '';
};
