import { EditorState } from '@codemirror/state';
import type { EditorStateConfig } from '@codemirror/state';
import { expect, test } from 'vitest';
import { activeBlocks, markdownLanguage, readBlocks } from '~/editor/blocks';

const stateOf = (text: string, selection?: EditorStateConfig['selection']) =>
    EditorState.create({ doc: text, selection, extensions: markdownLanguage });

const kinds = (text: string) => readBlocks(stateOf(text)).map((b) => [b.kind, b.depth]);
const marks = (text: string) => readBlocks(stateOf(text)).map((b) => b.marks);

test('temel bloklar', () => {
    expect(kinds('# A\n\nmetin\n\n- x\n  - y\n\n1. z\n\n- [ ] t\n\n> q\n\n---')).toEqual([
        ['heading', 0],
        ['paragraph', 0],
        ['bullet', 0],
        ['bullet', 1],
        ['ordered', 0],
        ['task', 0],
        ['quote', 0],
        ['rule', 0],
    ]);
});

test('işaret boşluğu da kapsar', () => {
    expect(readBlocks(stateOf('## Plan'))[0]).toMatchObject({
        level: 2,
        marks: [{ from: 0, to: 3 }],
    });
    expect(readBlocks(stateOf('- [x] iş'))[0]).toMatchObject({
        done: true,
        marks: [{ from: 0, to: 6 }],
    });
});

test('çok satırlı alıntıda her satırın işareti var', () => {
    expect(readBlocks(stateOf('> bir\n> iki'))[0]!.marks).toEqual([
        { from: 0, to: 2 },
        { from: 6, to: 8 },
    ]);
});

test('alıntı içindeki liste bir düzey içeridedir', () => {
    expect(kinds('> - x')).toEqual([['bullet', 1]]);
});

test('liste içindeki tablo ve kod ham kalır', () => {
    expect(kinds('- x\n\n  ```js\n  a\n  ```')).toEqual([
        ['bullet', 0],
        ['raw', 1],
    ]);
    expect(kinds('> | A |\n> | - |\n> | x |')).toEqual([['raw', 1]]);
});

test('üst bilgi başlık sayılmaz', () => {
    expect(kinds('---\ntitle: x\n---\n\n# A')).toEqual([
        ['frontmatter', 0],
        ['heading', 0],
    ]);
});

test('seçimin dokunduğu bütün bloklar etkindir', () => {
    const s = stateOf('# A\n\nb\n\nc', { anchor: 1, head: 5 });
    expect(activeBlocks(s, readBlocks(s)).map((b) => b.kind)).toEqual(['heading', 'paragraph']);
});

test('iç içe maddenin işareti satır başından başlar', () => {
    expect(marks('- x\n  - y')).toEqual([[{ from: 0, to: 2 }], [{ from: 4, to: 8 }]]);
});

test('alıntı ve liste işareti aynı satırda tek parçadır', () => {
    expect(marks('> - x')).toEqual([[{ from: 0, to: 4 }]]);
});

test('girintili devam satırında yalnızca girinti işarettir', () => {
    expect(marks('- x\n  devam')).toEqual([
        [
            { from: 0, to: 2 },
            { from: 4, to: 6 },
        ],
    ]);
});

test('önünde bir şey olmayan satırın işareti yoktur', () => {
    expect(marks('bir\niki')).toEqual([[]]);
    expect(marks('> bir\niki')).toEqual([[{ from: 0, to: 2 }]]);
});

test('altı çizgili başlıkta alt satır işarettir', () => {
    expect(readBlocks(stateOf('Başlık\n==='))).toEqual([
        {
            kind: 'heading',
            level: 1,
            depth: 0,
            done: false,
            from: 0,
            to: 10,
            marks: [{ from: 7, to: 10 }],
        },
    ]);
    expect(marks('> Ad\n> ---')).toEqual([
        [
            { from: 0, to: 2 },
            { from: 5, to: 10 },
        ],
    ]);
});

test('kapanış işareti kenara alınmaz', () => {
    expect(marks('## A ##')).toEqual([[{ from: 0, to: 3 }]]);
});

test('metni olmayan başlık, madde, görev ve alıntı da bloktur', () => {
    expect(kinds('# ')).toEqual([['heading', 0]]);
    expect(kinds('- ')).toEqual([['bullet', 0]]);
    expect(kinds('- [ ] ')).toEqual([['task', 0]]);
    expect(kinds('> ')).toEqual([['quote', 0]]);
    expect(marks('- [ ] ')).toEqual([[{ from: 0, to: 6 }]]);
    expect(marks('> ')).toEqual([[{ from: 0, to: 2 }]]);
    expect(kinds('-\n  - y')).toEqual([
        ['bullet', 0],
        ['bullet', 1],
    ]);
});

test('yalnız > satırı üstündeki alıntıya aittir', () => {
    expect(readBlocks(stateOf('> a\n>\n> b'))).toMatchObject([
        {
            kind: 'quote',
            from: 0,
            to: 5,
            marks: [
                { from: 0, to: 2 },
                { from: 4, to: 5 },
            ],
        },
        { kind: 'quote', from: 6, to: 9, marks: [{ from: 6, to: 8 }] },
    ]);
    expect(kinds('>     ')).toEqual([['raw', 1]]);
});

test('listedeki yalnız > satırı alıntı düzeyinde boş bir alıntıdır', () => {
    expect(readBlocks(stateOf('> - x\n>'))).toMatchObject([
        { kind: 'bullet', depth: 1, from: 0, to: 5 },
        { kind: 'quote', depth: 0, from: 6, to: 7, marks: [{ from: 6, to: 7 }] },
    ]);
    expect(kinds('> - x\n>\n> - y')).toEqual([
        ['bullet', 1],
        ['quote', 0],
        ['bullet', 1],
    ]);
    expect(kinds('> - x\n>   - y\n>\n>\n> - z')).toEqual([
        ['bullet', 1],
        ['bullet', 2],
        ['quote', 0],
        ['bullet', 1],
    ]);
    expect(readBlocks(stateOf('- > - x\n  >\n  > - y'))[1]).toMatchObject({
        kind: 'quote',
        depth: 1,
        marks: [{ from: 8, to: 11 }],
    });
    expect(kinds('> > - x\n> >\n> > - y')).toEqual([
        ['bullet', 2],
        ['quote', 1],
        ['bullet', 2],
    ]);
});

test('aralık verilince yalnızca ona dokunan bloklar okunur', () => {
    const text = [
        '---\ntitle: x\n---\n\n# A\n\nbir\niki\n\n- x\n  devam\n\n  - y\n\n  iki\n- [x] z',
        '> a\n>\n>\n> - x\n>   - y\n>\n>\n> 1. z\n>\n> > b\n> >\n> > c\n\n```\nkod\n\n```\n\nAd\n---\n\n---',
    ];

    for (const state of text.map((part) => stateOf(part))) {
        const blocks = readBlocks(state);

        for (let from = 0; from <= state.doc.length; from++) {
            for (let to = from; to <= state.doc.length; to++) {
                expect(readBlocks(state, { from, to })).toEqual(
                    blocks.filter((block) => block.from <= to && block.to >= from),
                );
            }
        }
    }
});

test('madde ve alıntının sonraki blokları bir düzey içeridedir', () => {
    expect(kinds('- x\n\n  iki\n\n  > q')).toEqual([
        ['bullet', 0],
        ['paragraph', 1],
        ['quote', 1],
    ]);
    expect(kinds('> # A\n> > b')).toEqual([
        ['heading', 1],
        ['quote', 1],
    ]);
});

test('ham bloklarda işaret metnin parçasıdır', () => {
    expect(readBlocks(stateOf('> ```\n> a\n> ```'))).toMatchObject([
        { kind: 'raw', from: 0, to: 15, marks: [] },
    ]);
    expect(readBlocks(stateOf('```\na\n```'))).toMatchObject([{ kind: 'code', marks: [] }]);
});

test('desteklenmeyen yazım düz metindir', () => {
    expect(kinds('<div>x</div>\n\n[a]: http://b.c')).toEqual([
        ['paragraph', 0],
        ['paragraph', 0],
    ]);
});

test('kapanmayan --- üst bilgi değil çizgidir', () => {
    expect(kinds('---\n\n# A')).toEqual([
        ['rule', 0],
        ['heading', 0],
    ]);
});

test('üst bilgi sonradan kapanınca ve açılınca bloklar yenilenir', () => {
    const open = stateOf('---\ntitle: x\n\n# A');
    const closed = open.update({ changes: { from: 13, insert: '---\n' } }).state;
    const reopened = closed.update({ changes: { from: 13, to: 17 } }).state;

    expect(readBlocks(closed)).toMatchObject([
        { kind: 'frontmatter', from: 0, to: 16, marks: [] },
        { kind: 'heading' },
    ]);
    expect(readBlocks(reopened)).toEqual(readBlocks(open));
});

test('uzun belgenin sonundaki bloklar da okunur', () => {
    expect(readBlocks(stateOf(`${'metin\n\n'.repeat(1000)}# Son`))).toHaveLength(1001);
});

test('büyük belgenin sonundaki işaret ilk okumada bulunur', () => {
    const state = stateOf(`${'metin *vurgu*\n\n'.repeat(20_000)}- son`);
    const { length } = state.doc;

    expect(readBlocks(state, { from: length, to: length })).toMatchObject([{ kind: 'bullet' }]);
});

test('metin satır sonları çevrilmeden tutulur', () => {
    const state = stateOf('a\r\nb');

    expect(state.doc.toString()).toBe('a\r\nb');
    expect(state.lineBreak).toBe('\n');
});
