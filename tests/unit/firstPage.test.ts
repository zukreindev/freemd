import { describe, expect, test } from 'vitest';
import { firstPageText } from '~/utils/firstPage';

const PARAGRAPH = 'Hamurun işi çoğunlukla beklemek. '.repeat(10).trim();
const paragraphs = (count: number) => Array.from({ length: count }, () => PARAGRAPH).join('\n\n');
// far more than a page
const FILLED = paragraphs(300);

const rows = (count: number) =>
    Array.from({ length: count }, (_, index) => `| satır ${index} | uzunca bir hücre |`).join('\n');

test('kısa belge olduğu gibi gider', () => {
    const text = `---\na: b\n---\n\n${paragraphs(20)}\n`;

    expect(firstPageText(text)).toBe(text);
});

test('uzun belge bir bloğun sonunda kesilir', () => {
    const excerpt = firstPageText(`# Başlık\n\n${FILLED}`);

    expect(excerpt.length).toBeLessThan(40_000);
    expect(excerpt.length).toBeGreaterThan(24_000);
    expect(excerpt.startsWith('# Başlık\n\nHamurun')).toBe(true);
    expect(excerpt.endsWith(`\n\n${PARAGRAPH}`)).toBe(true);
});

describe('kesilen yerin birinci sayfayı değiştirmediği yerler', () => {
    const START = paragraphs(80);

    test.each([
        ['tablo', `| a | b |\n|---|---|\n${rows(900)}\n| ${'geniş'.repeat(40)} | son |`],
        ['boş satırlı kod', `\`\`\`js\n${'let a = 1;\n\n'.repeat(2000)}son\n\`\`\``],
        ['aralıklı liste', `${'- madde bir\n- madde iki\n'.repeat(900)}\n- son`],
        ['alt satır çizgili başlık', `${'uzun başlık\n'.repeat(2000)}===`],
    ])('%s bölünmez', (_name, block) => {
        const text = `${START}\n\n${block}\n\n${FILLED}`;

        expect(firstPageText(text)).toBe(`${START}\n\n${block}`);
    });

    test('aşağıda tanımlanan bağlantılar kalır, koddakiler alınmaz', () => {
        const code = '```\n[kod]: https://c.d\n```';
        const definitions = '[bir]: https://a.b "Başlık"\n[iki]: <https://a.b/c d>';
        const excerpt = firstPageText(
            `[bir], [a][iki], [kod]\n\n${FILLED}\n\n${code}\n\n${definitions}`,
        );

        expect(excerpt.length).toBeLessThan(40_000);
        expect(excerpt).toContain('\n\n[bir]: https://a.b "Başlık"');
        expect(excerpt).toContain('\n\n[iki]: <https://a.b/c d>');
        expect(excerpt).not.toContain('[kod]:');
    });
});

describe('sayfada yer tutmayan metin sayılmaz', () => {
    test.each([
        ['üst bilgi', `---\n${'anahtar: uzun bir değer\n'.repeat(2000)}---`],
        [
            'bağlantı tanımı',
            Array.from(
                { length: 900 },
                (_, i) => `[${i}]: https://example.com/${'a'.repeat(60)}`,
            ).join('\n'),
        ],
        ['bağlantı adresi', `[a](https://example.com/${'uzun'.repeat(20)}) `.repeat(500).trim()],
        ['boş satır', '\n'.repeat(30_000)],
    ])('%s', (_name, hidden) => {
        const excerpt = firstPageText(`${hidden}\n\n${FILLED}`);

        expect(excerpt.startsWith(`${hidden}\n\nHamurun`)).toBe(true);
        expect(excerpt.length - hidden.length).toBeGreaterThan(24_000);
    });
});
