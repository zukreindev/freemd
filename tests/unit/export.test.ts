import { describe, expect, test } from 'vitest';
import type { PdfOptions } from '~/utils/backend';
import { exportNameOf } from '~/utils/documents';
import {
    evenMargins,
    fitMargins,
    HTML_PAGE,
    marginLimitOf,
    pdfPageOf,
    printAreaOf,
} from '~/utils/export';

const pdf = (paper: PdfOptions['paper'], landscape = false): PdfOptions => ({
    paper,
    landscape,
    margins: evenMargins(20),
    fontPt: 11,
    pageNumbers: true,
});

test.each([
    ['a4', false, 210, 297],
    ['a4', true, 297, 210],
    ['a5', false, 148, 210],
    ['a5', true, 210, 148],
    ['letter', false, 216, 279],
    ['letter', true, 279, 216],
] as const)('%s, yatay %s: %i x %i mm', (paper, landscape, width, height) => {
    expect(pdfPageOf(pdf(paper, landscape))).toEqual({ width, height });
});

describe('boşluklar', () => {
    test.each([
        [210, 84],
        [297, 118],
        [148, 59],
        [216, 86],
        [279, 111],
        [1100, 440],
        [760, 304],
    ])('%i ölçüsünün sınırı %i', (size, limit) => {
        expect(marginLimitOf(size)).toBe(limit);
    });

    test('her kenar kendi yönünün sınırında kalır', () => {
        expect(fitMargins(evenMargins(500), pdfPageOf(pdf('a4')))).toEqual({
            top: 118,
            right: 84,
            bottom: 118,
            left: 84,
        });
        expect(fitMargins(evenMargins(500), HTML_PAGE)).toEqual({
            top: 304,
            right: 440,
            bottom: 304,
            left: 440,
        });
    });

    test('eksi olmaz, tam sayıya yuvarlanır', () => {
        const margins = { top: -3, right: 12.4, bottom: 12.5, left: 0 };

        expect(fitMargins(margins, HTML_PAGE)).toEqual({ top: 0, right: 12, bottom: 13, left: 0 });
    });
});

describe('önerilen ad', () => {
    test.each([
        ['Ekşi maya ekmeği.md', 'Ekşi maya ekmeği'],
        ['Not.v2.MARKDOWN', 'Not.v2'],
    ])('%s belgesi %s olur, başlığına bakılmaz', (name, expected) => {
        expect(exportNameOf(name, 'Başlık')).toBe(expected);
    });

    test.each([
        ['Pazar listesi', 'Pazar listesi'],
        ['Ne: "a/b" \\ <c> | d? *', 'Ne ab c d'],
        ['Son nokta. . ', 'Son nokta'],
        ['? a', 'a'],
        ['a\tb', 'a b'],
        ['a\u0007b', 'ab'],
        ['???', 'Adsız'],
        ['...', 'Adsız'],
        ['', 'Adsız'],
    ])('adsız belgenin ilk başlığı %j ise %s', (heading, expected) => {
        expect(exportNameOf('Adsız', heading)).toBe(expected);
    });

    test('çok uzun başlık bir dosya adına sığacak kadar kısalır', () => {
        const name = exportNameOf('Adsız', '😀 uzun '.repeat(100));

        expect(name.length).toBeLessThanOrEqual(200);
        expect(name.isWellFormed()).toBe(true);
        expect(name.startsWith('😀 uzun 😀')).toBe(true);
    });
});

describe('printAreaOf', () => {
    const a4 = { width: 210, height: 297 };

    // measured in PDFs that WebView2 made
    test.each([
        [a4, [12, 12, 12, 12], 704, 1032],
        [a4, [12, 17, 12, 7], 703, 1032],
        [a4, [20, 10, 20, 40], 605, 972],
        [a4, [59, 59, 24, 24], 481, 809],
        [a4, [32, 32, 32, 32], 552, 881],
        [a4, [0, 0, 0, 0], 794, 1123],
    ])('%o sayfada %j boşlukla PDF ile aynı pikseldir', (page, sides, width, height) => {
        const [top, right, bottom, left] = sides as [number, number, number, number];

        expect(printAreaOf(page, { top, right, bottom, left })).toEqual({ width, height });
    });
});
