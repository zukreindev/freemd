import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { EditorView, keymap } from '@codemirror/view';
import type {} from '@vitest/browser-playwright';
import { beforeAll, beforeEach, expect, test } from 'vitest';
import { cdp, page, userEvent } from 'vitest/browser';
import { markdownLanguage } from '~/editor/blocks';
import { hangingMarks } from '~/editor/marks';
import '~/assets/css/tokens.css';
import '~/assets/css/editor.css';

const SAMPLE = '# Bir\n\nmetin\n\n- iki\n  - üç\n\n> dört\n> beş\n\n- [ ] altı';

const SOURCE_MARK = /^(?:\s|>|#+ |[-*+] (?:\[.\] )?|\d+[.)] )*/;

let view: EditorView;

const lineElement = (line: number) =>
    view.contentDOM.querySelectorAll<HTMLElement>('.cm-line')[line - 1]!;

const letters = (line: number) => {
    const walker = document.createTreeWalker(lineElement(line), NodeFilter.SHOW_TEXT, (node) =>
        node.parentElement!.closest('.fm-mark')
            ? NodeFilter.FILTER_REJECT
            : NodeFilter.FILTER_ACCEPT,
    );
    const range = document.createRange();

    range.setStart(walker.nextNode()!, 0);
    range.setEnd(walker.currentNode, walker.currentNode.nodeValue!.length);

    return range;
};

const textRect = (line: number) => letters(line).getBoundingClientRect().toJSON();
const textLeft = (line: number) => textRect(line).left;
const lineHeight = (line: number) => lineElement(line).getBoundingClientRect().height;
const lineText = (line: number) => view.state.doc.line(line).text;
const cursorPos = () => view.state.selection.main.head;
const cursorLine = () => view.state.doc.lineAt(cursorPos()).number;

const setText = (text: string) =>
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });

const select = (anchor: number, head = anchor) => {
    view.focus();
    view.dispatch({ selection: { anchor, head } });
};

const placeCursorAtTextStart = (line: number) =>
    select(view.state.doc.line(line).from + SOURCE_MARK.exec(lineText(line))![0].length);
const placeCursorAtTextEnd = (line: number) => select(view.state.doc.line(line).to);
const placeCursor = placeCursorAtTextEnd;

const selectLine = (line: number) => {
    const { from, to } = view.state.doc.line(line);

    select(from, to);
};

const press = (key: string) => userEvent.keyboard(`{${key}}`);

const clickMark = (line: number) =>
    userEvent.click(lineElement(line).querySelector<HTMLElement>('.fm-mark')!);

const clipboardText = (type: 'copy' | 'cut') => {
    const event = new ClipboardEvent(type, {
        bubbles: true,
        cancelable: true,
        clipboardData: new DataTransfer(),
    });

    view.contentDOM.dispatchEvent(event);

    return event.clipboardData!.getData('text/plain');
};

const copiedText = () => clipboardText('copy');
const cutText = () => clipboardText('cut');

const drag = (from: [number, number], to: [number, number]) =>
    userEvent.pointer([
        { coords: { x: from[0], y: from[1] }, keys: '[MouseLeft>]' },
        { coords: { x: to[0], y: to[1] } },
        { keys: '[/MouseLeft]' },
    ]);

const rowCenter = ({ top, bottom }: DOMRect) => (top + bottom) / 2;
const caretLeft = () => view.coordsAtPos(cursorPos(), 1)!.left;

const markLook = (line: number) => {
    const { content, opacity } = getComputedStyle(
        lineElement(line).querySelector('.fm-mark')!,
        '::before',
    );

    return opacity === '0' ? '' : content.replaceAll('"', '');
};

const compose = async (steps: string[]) => {
    for (const text of steps) {
        await cdp().send('Input.imeSetComposition', {
            text,
            selectionStart: text.length,
            selectionEnd: text.length,
        });
    }

    await cdp().send('Input.insertText', { text: steps.at(-1)! });
};

beforeAll(async () => {
    await Promise.all(
        ['400 17px', '500 17px', '700 17px'].map((font) =>
            document.fonts.load(`${font} "Schibsted Grotesk"`, 'aığ'),
        ),
    );
    await document.fonts.load('400 17px "JetBrains Mono"', 'aığ');
    await document.fonts.ready;
});

beforeEach(() => {
    view?.destroy();
    view = new EditorView({
        parent: document.body,
        doc: SAMPLE,
        extensions: [
            history(),
            keymap.of([...defaultKeymap, ...historyKeymap]),
            EditorView.lineWrapping,
            markdownLanguage,
            hangingMarks,
        ],
    });
});

test('imleç bloğa girince metin kaymaz', async () => {
    for (const line of [1, 5, 6, 8, 9, 11]) {
        const before = textRect(line);

        placeCursor(line);
        expect(textRect(line)).toEqual(before);
    }
});

test('0. düzeydeki bütün metin aynı çizgide başlar', () => {
    const xs = [1, 3, 5, 8, 11].map(textLeft);

    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(0.5);
    expect(textLeft(6) - textLeft(5)).toBeCloseTo(28, 0);
});

test('sol ok işaretin içine girmez', async () => {
    placeCursorAtTextStart(5);
    await press('ArrowLeft');
    expect(cursorLine()).toBe(4);
});

test('işarete tıklayınca imleç metnin başına düşer', async () => {
    await clickMark(1);
    expect(cursorPos()).toBe(2);
});

test('kopyalanan satır işareti içerir', () => {
    selectLine(1);
    expect(copiedText()).toBe('# Bir');
});

test('birleşik harf başlıkta bölünmez', async () => {
    placeCursorAtTextEnd(1);
    await compose(['^', 'â']);
    expect(lineText(1)).toBe('# Birâ');
});

test('boş satır 0,8 em, ikinci boş satır tam yükseklikte', () => {
    setText('a\n\n\nb');
    expect(lineHeight(2)).toBeCloseTo(17 * 0.8, 0);
    expect(lineHeight(3)).toBeCloseTo(17 * 1.7, 0);
});

test('işaret kendi metninin hemen solunda ve ilk satırıyla aynı hizada durur', () => {
    setText('## a\n\n- b\n  1. c\n\n> d\n\n- [ ] e\n\n> - f\n\n> # g');

    for (const line of [1, 3, 4, 6, 8, 10, 12]) {
        const mark = [...lineElement(line).querySelectorAll('.fm-mark')].at(-1)!;
        const { right, top, bottom } = mark.getBoundingClientRect();
        const text = textRect(line);
        // the letters are not centered to the pixel in their row
        const offset = (top + bottom) / 2 - (text.top + text.bottom) / 2;

        expect(right).toBeCloseTo(text.left, 0);
        expect(Math.abs(offset)).toBeLessThan(1);
    }
});

test('dış düzeyin işareti kendi düzeyinde kalır', () => {
    setText('dış\n\n> - iç');

    const [quote, bullet] = lineElement(3).querySelectorAll('.fm-mark');

    expect(quote!.getBoundingClientRect().right).toBeCloseTo(textLeft(1), 0);
    expect(bullet!.getBoundingClientRect().right).toBeCloseTo(textLeft(1) + 28, 0);
});

test('işaret satırı uzatmaz', () => {
    setText('# a\n\n## b\n\n- c\n\n> d');

    expect(lineHeight(1)).toBeCloseTo(17 * 2.5 * (1.12 + 0.35) - 17 * 0.8, 0);
    expect(lineHeight(3)).toBeCloseTo(17 * 1.5 * (1.3 + 1.35) - 17 * 0.8, 0);
    expect(lineHeight(5)).toBeCloseTo(17 * 1.7, 0);
    expect(lineHeight(7)).toBeCloseTo(17 * 1.15 * (1.55 + 2 * 1.1) - 2 * 17 * 0.8, 0);
});

test('işaret blok etkinken kaynaktaki gibi, değilken sade görünür', async () => {
    setText('## a\n\n* b\n\n12. c\n\n> d\n> e\n\nf');
    select(view.state.doc.length);
    await expect.poll(() => [1, 3, 5, 7, 8].map(markLook)).toEqual(['', '•', '12.', '“', '']);

    for (const [line, look] of [
        [1, '##'],
        [3, '*'],
        [5, '12.'],
        [7, '>'],
        [8, '>'],
    ] as const) {
        placeCursor(line);
        await expect.poll(() => markLook(line)).toBe(look);
    }
});

test('etkin bloğun işareti ve görev kutusu vurgu rengindedir', () => {
    const colorOf = (line: number) =>
        getComputedStyle(lineElement(line).querySelector('.fm-mark')!).color;

    for (const line of [1, 5, 8, 11]) {
        placeCursor(3);
        expect(colorOf(line)).toBe('rgb(102, 108, 119)');
        placeCursor(line);
        expect(colorOf(line)).toBe('rgb(35, 71, 217)');
    }
});

test('yukarı ve aşağı ok bütün bloklarda sütunu korur', async () => {
    const text = 'yeterince uzun metin';
    const lines = [
        ...[`# ${text}`, '', `${text}`, '', `- ${text}`, `  - ${text}`, `- [ ] ${text}`, ''],
        ...[`1. ${text}`, '', `> ${text}`, `> ${text}`, '>', `> - ${text}`, '', '```', text, '```'],
        ...['', `| ${text} |`, '| - |', '', '---', '', text, '==='],
    ];

    setText(lines.join('\n'));
    select(6);

    const left = caretLeft();
    const visit = async (key: string) => {
        const visited = [cursorLine()];

        for (let i = 1; i < lines.length; i++) {
            await press(key);
            visited.push(cursorLine());

            if (lineText(cursorLine()).includes(text)) {
                expect(Math.abs(caretLeft() - left)).toBeLessThan(12);
            }
        }

        return visited;
    };
    const numbers = lines.map((_, index) => index + 1);

    expect(await visit('ArrowDown')).toEqual(numbers);
    expect(await visit('ArrowUp')).toEqual(numbers.toReversed());
});

test('aşağı ok altı çizgili başlıktan sonra satır atlamaz', async () => {
    setText('Ad\n===\n\nmetin');
    select(0);

    const visited: number[] = [];

    for (let i = 0; i < 3; i++) {
        await press('ArrowDown');
        visited.push(cursorLine());
    }

    expect(visited).toEqual([2, 3, 4]);
});

test('sağ ve sol ok işaretin üstünden atlar', async () => {
    placeCursorAtTextEnd(5);
    await press('ArrowRight');
    expect(cursorPos()).toBe(view.state.doc.line(6).from + 4);
    await press('ArrowLeft');
    expect(cursorPos()).toBe(view.state.doc.line(5).to);
    placeCursorAtTextStart(1);
    await press('ArrowLeft');
    expect(cursorPos()).toBe(2);
});

test('Shift+Home metnin başına kadar seçer', async () => {
    for (const line of [1, 5, 6, 9, 11]) {
        const { to } = view.state.doc.line(line);

        placeCursorAtTextStart(line);

        const start = cursorPos();

        select(to);
        await userEvent.keyboard('{Shift>}{Home}{/Shift}');
        expect(view.state.selection.main).toMatchObject({ anchor: to, head: start });
        await press('Home');
        expect(cursorPos()).toBe(start);
    }
});

test('fareyle başlıktan listeye seçilen metin işaretleriyle kopyalanır', async () => {
    const [heading, item] = [textRect(1), textRect(5)];

    for (const left of [heading.left + 1, heading.left - 30]) {
        await drag([left, rowCenter(heading)], [item.right + 40, rowCenter(item)]);
        expect(copiedText()).toBe('# Bir\n\nmetin\n\n- iki');
    }
});

test('tek satırın içindeki seçim işareti almaz', () => {
    select(2, 5);
    expect(copiedText()).toBe('Bir');
});

test('kesilen satırların işareti geride kalmaz', async () => {
    select(2, 19);
    expect(cutText()).toBe('# Bir\n\nmetin\n\n- iki');
    expect(lineText(1)).toBe('');
    await userEvent.keyboard('{Control>}z{/Control}');
    expect(view.state.doc.toString()).toBe(SAMPLE);
});

test('bütün belge seçilince ilk işaret de silinir', async () => {
    placeCursor(1);
    await userEvent.keyboard('{Control>}a{/Control}{Delete}');
    expect(view.state.doc.length).toBe(0);
});

test('metnin başında Backspace işaretin tamamını, Delete yalnızca harfi siler', async () => {
    for (const [line, text] of [
        [1, 'Bir'],
        [5, 'iki'],
        [6, 'üç'],
        [9, 'beş'],
        [11, 'altı'],
    ] as const) {
        const source = lineText(line);

        placeCursorAtTextStart(line);
        await press('Backspace');
        expect(lineText(line)).toBe(text);
        await userEvent.keyboard('{Control>}z{/Control}');
        expect(lineText(line)).toBe(source);
        await press('Delete');
        expect(lineText(line)).toBe(source.replace(text, text.slice(1)));
        await userEvent.keyboard('{Control>}z{/Control}');
    }
});

test('satır sonunda Delete sonraki satırın işaretini metne katmaz', async () => {
    placeCursorAtTextEnd(8);
    await press('Delete');
    expect(lineText(8)).toBe('> dörtbeş');
    placeCursor(4);
    await press('Delete');
    expect(lineText(4)).toBe('- iki');
});

test('ekranın dışındaki işaret de tek parça silinir', async () => {
    setText(`### Uzak\n\n${'metin\n\n'.repeat(500)}`);
    view.dom.style.height = '400px';
    placeCursorAtTextStart(1);
    view.scrollDOM.scrollTop = view.scrollDOM.scrollHeight;
    await expect.poll(() => view.viewport.from).toBeGreaterThan(100);
    await press('Backspace');
    expect(lineText(1)).toBe('Uzak');
});

test('birleşik harf metnin başında ve boş başlıkta da bölünmez', async () => {
    placeCursorAtTextStart(1);
    await compose(['^', 'â']);
    expect(lineText(1)).toBe('# âBir');
    setText('# ');
    select(2);
    await compose(['^', 'â']);
    expect(lineText(1)).toBe('# â');
});

test('işareti yazınca metin kenardaki çizgide başlar', async () => {
    setText('');
    select(0);
    await userEvent.keyboard('- a');
    expect(lineText(1)).toBe('- a');
    expect(textLeft(1)).toBe(lineElement(1).getBoundingClientRect().left);
});

test('uzun maddenin alt satırları metinle aynı hizadadır', () => {
    setText(`- ${'uzun madde '.repeat(30)}`);

    const rows = [...letters(1).getClientRects()].filter(({ width }) => width > 20);

    expect(rows.length).toBeGreaterThan(1);
    for (const { left } of rows) expect(left).toBeCloseTo(rows[0]!.left, 1);
});

test('dar pencerede yana taşma olmaz', async () => {
    await page.viewport(400, 820);
    setText(`${SAMPLE}\n\n\`\`\`\n${'kod'.repeat(60)}\n\`\`\`\n\n# ${'uzun'.repeat(30)}`);

    expect(view.scrollDOM.scrollWidth).toBe(view.scrollDOM.clientWidth);
    expect(document.documentElement.scrollWidth).toBe(400);
    await page.viewport(1200, 820);
});
