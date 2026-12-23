import { EditorState } from '@codemirror/state';
import { expect, test } from 'vitest';
import { markdownLanguage } from '~/editor/blocks';
import { readStats } from '~/editor/stats';

const stateOf = (doc: string, anchor = 0) =>
    EditorState.create({ doc, selection: { anchor }, extensions: markdownLanguage });

const words = (doc: string) => readStats(stateOf(doc)).words;

test('sayım kod bloğunu ve üst bilgiyi atlar', () => {
    expect(
        readStats(stateOf('---\nx: 1\n---\n\n# Bir iki\n\n**üç** dört\n\n```\nbeş\n```')).words,
    ).toBe(4);
});

test.each([
    ['', 0],
    ["İstanbul'a e-posta’yı 2,5 -- - '", 4],
    ['bir https://a.b/c-d iki <https://e.f> [üç](https://g.h)', 3],
    ["**Ka**lın'ı [tarif](https://a.b)te `kod`u", 3],
    ['1. bir\n2. iki\n\n- [x] üç\n\n> dört', 4],
    ['- a\n\n  ```js\n  b\n  ```\n\n      c\n', 1],
    ['| a | b |\n| - | - |\n| c | |', 3],
    ['a\u0302b', 1],
])('%j içinde %i kelime var', (doc, count) => expect(words(doc)).toBe(count));

test('başlıklar düzeyi, sade metni ve yeriyle gelir', () => {
    const doc =
        '# **Bir** `iki` [üç](https://a.b) ##\n\n> ## Alt\n\nAd\nSoyad\n---\n\n# \n\n```\n# x\n```';

    expect(readStats(stateOf(doc)).headings).toEqual([
        { level: 1, text: 'Bir iki üç', pos: 0 },
        { level: 2, text: 'Alt', pos: doc.indexOf('## Alt') },
        { level: 2, text: 'Ad Soyad', pos: doc.indexOf('Ad') },
    ]);
});

test('etkin başlık imlecin üstündeki son başlıktır', () => {
    const doc = 'önce\n\n# Bir\n\nmetin\n\n## İki';
    const activeAt = (text: string) => readStats(stateOf(doc, doc.indexOf(text))).active;

    expect(activeAt('önce')).toBeNull();
    expect(activeAt('Bir')).toBe(0);
    expect(activeAt('metin')).toBe(0);
    expect(activeAt('İki')).toBe(1);
    expect(readStats(stateOf('')).active).toBeNull();
});
