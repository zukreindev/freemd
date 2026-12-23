import { EditorState } from '@codemirror/state';
import { expect, test } from 'vitest';
import { markdownLanguage } from '~/editor/blocks';
import { decorateInline, inlineMarks, isOpenableUrl } from '~/editor/inline';

const OUTSIDE = '\n\nson';

const decorationsOf = (text: string, cursor: 'içeride' | 'dışarıda') => {
    const doc = `${text}${OUTSIDE}`;
    const state = EditorState.create({
        doc,
        selection: { anchor: cursor === 'içeride' ? 0 : doc.length },
        extensions: [markdownLanguage, inlineMarks],
    });
    const looks: { from: number; to: number; class?: string; url?: string }[] = [];
    const { decorations } = decorateInline(state, [{ from: 0, to: doc.length }]);

    decorations.between(0, text.length, (from, to, { spec }) => {
        looks.push({ from, to, class: spec.class, url: spec.attributes?.['data-url'] });
    });

    return looks;
};

const visibleText = (text: string, { cursor }: { cursor: 'içeride' | 'dışarıda' }) => {
    const hidden = decorationsOf(text, cursor).filter((decoration) => !decoration.class);

    return [...text]
        .filter((_, index) => !hidden.some(({ from, to }) => from <= index && index < to))
        .join('');
};

const looks = (text: string) =>
    decorationsOf(text, 'içeride').map((look) => [text.slice(look.from, look.to), look.class]);

const urls = (text: string) =>
    decorationsOf(text, 'dışarıda')
        .filter((look) => look.class === 'fm-link')
        .map(({ url }) => url);

test('satır içi işaretler yalnızca etkin blokta görünür', () => {
    expect(visibleText('a **b** `c`', { cursor: 'dışarıda' })).toBe('a b c');
    expect(visibleText('a **b** `c`', { cursor: 'içeride' })).toBe('a **b** `c`');
});

test.each([
    ['https://a.b', true],
    ['http://a.b', true],
    ['mailto:a@b.c', true],
    ['javascript:alert(1)', false],
    ['file:///C:/x', false],
    ['notlar.md', false],
    ['HTTPS://A.B', true],
    ['MailTo:a@b.c', true],
    ['JavaScript:alert(1)', false],
    ['httpsx://a.b', false],
    [' javascript:alert("https://a.b")', false],
    ['vbscript:https://a.b', false],
    ['', false],
])('%s açılabilir mi: %s', (url, ok) => expect(isOpenableUrl(url)).toBe(ok));

test.each([
    ['*a* ~~b~~ ***c***', 'a b c'],
    ['[a **b**](https://c.d "e") f', 'a b f'],
    ['<https://a.b>', 'https://a.b'],
    ['## a ##', '## a '],
    ['> **a\n> b** [c](\n> https://d.e)', '> a\n> b c\n> '],
    ['- [ ] **a**', '- [ ] a'],
])('%j dışarıdan %j görünür', (text, visible) => {
    expect(visibleText(text, { cursor: 'dışarıda' })).toBe(visible);
    expect(visibleText(text, { cursor: 'içeride' })).toBe(text);
});

test.each([
    '![a](b.png)',
    '<b>a</b>',
    '<div>\n**a**\n</div>',
    '[a] [b][c]',
    '[a]()',
    '[](https://a.b)',
    '[a]: https://b.c',
    '```\n**a**\n```',
    '- a\n\n  ```\n  **a**\n  ```',
    '> | **a** |\n> | - |',
    '\\*a\\*',
])('%j yazıldığı gibi görünür', (text) => {
    expect(visibleText(text, { cursor: 'dışarıda' })).toBe(text);
    expect(looks(text).filter(([, look]) => look !== 'fm-fence')).toEqual([]);
});

test('etkin blokta işaretler soluk, metin biçimlidir', () => {
    expect(looks('**a** *b* ~~c~~ `d` [e](https://f.g)')).toEqual([
        ['**', 'fm-faded'],
        ['a', 'fm-bold'],
        ['**', 'fm-faded'],
        ['*', 'fm-faded'],
        ['b', 'fm-italic'],
        ['*', 'fm-faded'],
        ['~~', 'fm-faded'],
        ['c', 'fm-strike'],
        ['~~', 'fm-faded'],
        ['`', 'fm-faded'],
        ['d', 'fm-code'],
        ['`', 'fm-faded'],
        ['[', 'fm-faded'],
        ['e', 'fm-link'],
        ['](https://f.g)', 'fm-faded'],
    ]);
});

test('bağlantı yalnızca açılabilen adresi taşır', () => {
    expect(urls('[a](https://b.c) <https://d.e> https://f.g')).toEqual([
        'https://b.c',
        'https://d.e',
        'https://f.g',
    ]);
    expect(urls('[a](<https://b.c/d e>) [f](https://g.h/i_\\(j\\))')).toEqual([
        'https://b.c/d e',
        'https://g.h/i_(j)',
    ]);
    expect(urls('www.a.b c@d.e')).toEqual(['http://www.a.b', 'mailto:c@d.e']);
    expect(urls('[https://a.b](https://c.d)')).toEqual(['https://c.d']);
    expect(urls('[a](javascript:alert(1)) [b](c.md)')).toEqual([undefined, undefined]);
});
