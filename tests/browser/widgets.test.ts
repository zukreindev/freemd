import { beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { cdp, page, userEvent } from 'vitest/browser';
import { inlineMarks, links } from '~/editor/inline';
import { tables } from '~/editor/table';
import { taskBoxes } from '~/editor/tasks';
import {
    caretLeft,
    click,
    cursorLine,
    cursorPos,
    letters,
    lineElement,
    lineHeight,
    lineText,
    loadFonts,
    measured,
    openEditor,
    placeCursor,
    placeCursorAtTextStart,
    press,
    select,
    setText,
    text,
    textRect,
    view,
    wordAtCursor,
} from './editor';

const TABLE = '| A | B |\n| - | -: |\n| x | 12 |';
const LINK_KINDS = '[a](https://b.c) d [e](javascript:alert(1))';

const handleOpen = vi.fn();

const element = (selector: string) => view.contentDOM.querySelector<HTMLElement>(selector)!;
const tableIsShown = () => Boolean(element('table'));
const textTop = (line: number) => letters(line).getClientRects()[0]!.top;
const colorOf = (target: Element) => getComputedStyle(target).color;
const placeCursorAt = select;
const placeCursorAtEnd = () => select(view.state.doc.length);
const pageScrollWidth = () => document.documentElement.scrollWidth;
const viewportWidth = () => document.documentElement.clientWidth;

const setTextOutside = (source: string) => {
    setText(`${source}\n\nson`);
    placeCursorAtEnd();
};

const rowTexts = () =>
    [...view.contentDOM.querySelectorAll('tr')].map((row) =>
        [...row.children].map((cell) => cell.textContent),
    );

const xHeightCenter = (line: number) => {
    const context = document.createElement('canvas').getContext('2d')!;
    const { fontWeight, fontSize, fontFamily } = getComputedStyle(lineElement(line));

    context.font = `${fontWeight} ${fontSize} ${fontFamily}`;

    const { fontBoundingBoxAscent, actualBoundingBoxAscent } = context.measureText('x');

    return textRect(line).top + fontBoundingBoxAscent - actualBoundingBoxAscent / 2;
};

const mouse = (
    type: 'mousePressed' | 'mouseMoved' | 'mouseReleased',
    x: number,
    y: number,
    buttons: number,
) =>
    cdp().send('Input.dispatchMouseEvent', {
        type,
        x,
        y,
        buttons,
        button: type === 'mouseMoved' ? 'none' : 'left',
        clickCount: type === 'mouseMoved' ? 0 : 1,
    });

const clickAt = async (target: Element) => {
    const { left, right, top, bottom } = target.getBoundingClientRect();
    const [x, y] = [(left + right) / 2, (top + bottom) / 2];

    await mouse('mousePressed', x, y, 1);
    await mouse('mouseReleased', x, y, 0);
};

beforeAll(loadFonts);
beforeEach(() => {
    handleOpen.mockClear();
    openEditor([inlineMarks, tables, taskBoxes, links(handleOpen)]);
});

test('tablo dışarıdayken tablo, tıklanınca ham metin ve en yakın hücre', async () => {
    setTextOutside(TABLE);
    expect(document.querySelectorAll('table td')).toHaveLength(2);
    await click('td:nth-child(2)');
    expect(document.querySelector('table')).toBeNull();
    expect(wordAtCursor()).toBe('12');
});

test('kutu metni değiştirir, imleci oynatmaz', async () => {
    setText('metin\n\n- [ ] iş');
    placeCursorAt(2);
    await click('.fm-task');
    expect(text()).toBe('metin\n\n- [x] iş');
    expect(cursorPos()).toBe(2);
    await click('.fm-task');
    expect(text()).toBe('metin\n\n- [ ] iş');
});

test('uzun kod satırı alt satıra geçmez, blok kayar', () => {
    setText(`\`\`\`\n${'x'.repeat(400)}\n\`\`\``);
    expect(lineHeight(2)).toBeLessThan(30);
    expect(pageScrollWidth()).toBeLessThanOrEqual(viewportWidth());
});

test('kod bloğu tek parça kayar ve imleci izler', async () => {
    setText(`\`\`\`\nkısa\n${'x'.repeat(400)}\n\`\`\`\n\nson`);

    const lefts = () => [1, 2, 3, 4].map((line) => lineElement(line).getBoundingClientRect().left);
    const before = lefts();
    const { left, right } = element('.fm-wash').getBoundingClientRect();
    const caretIsVisible = () => caretLeft() > left && caretLeft() < right;

    placeCursorAtTextStart(3);
    await press('End');
    await measured();

    const shifts = lefts().map((value, index) => value - before[index]!);

    expect(shifts[0]).toBeLessThan(-1000);
    expect(new Set(shifts).size).toBe(1);
    expect(caretIsVisible()).toBe(true);
    await userEvent.keyboard('yz');
    await measured();
    expect(lefts()[0]! - before[0]!).toBeLessThan(shifts[0]!);
    expect(caretIsVisible()).toBe(true);
    await press('Home');
    await measured();
    expect(lefts()).toEqual(before);
    expect(caretIsVisible()).toBe(true);
    expect(view.scrollDOM.scrollWidth).toBe(view.scrollDOM.clientWidth);
});

test('kod bloğunun zemini metin sütununu iki yandan 20 px aşar', () => {
    setText('metin\n\n```\nkod\n```\n\nson');

    const wash = element('.fm-wash').getBoundingClientRect();
    const line = lineElement(1).getBoundingClientRect();

    expect(line.left - wash.left).toBe(20);
    expect(wash.right - line.right).toBe(20);
    expect(textRect(4).left).toBeCloseTo(textRect(1).left, 0);
});

test('kod çiti dışarıdayken görünmez, yerini korur', async () => {
    setTextOutside('```js\nkod\n```');

    const heights = () => [1, 2, 3].map(lineHeight);
    const before = heights();
    const opacities = () =>
        [1, 2, 3].map(
            (line) =>
                getComputedStyle(lineElement(line).firstElementChild ?? lineElement(line)).opacity,
        );

    await expect.poll(opacities).toEqual(['0', '1', '0']);
    placeCursor(2);
    await expect.poll(opacities).toEqual(['0.85', '1', '0.85']);
    expect(heights()).toEqual(before);
    expect(colorOf(lineElement(1).firstElementChild!)).toBe('rgb(102, 108, 119)');
});

test('kod üç renkle boyanır', async () => {
    setTextOutside('```js\nconst a = "b"; // c\n```\n\n```rust\nfn a() {}\n```');

    const colors = (line: number) =>
        [...lineElement(line).querySelectorAll('span')].map((span) => [
            span.textContent,
            colorOf(span),
        ]);

    await expect
        .poll(() => colors(2), { timeout: 5000 })
        .toEqual([
            ['const', 'rgb(35, 71, 217)'],
            ['"b"', 'rgb(138, 75, 8)'],
            ['// c', 'rgb(102, 108, 119)'],
        ]);
    await expect.poll(() => colors(6), { timeout: 5000 }).toEqual([['fn', 'rgb(35, 71, 217)']]);
    expect(colorOf(lineElement(2))).toBe('rgb(23, 25, 30)');
});

test('tablonun hizası ve hücre biçimi kaynaktan gelir', () => {
    setTextOutside(
        '| a | b | c | d |\n| - | :- | -: | :-: |\n| **k** *i* | `x` | | [l](https://m.n) |\n| tek',
    );

    const cells = [...view.contentDOM.querySelectorAll('td')];

    expect(rowTexts()).toEqual([
        ['a', 'b', 'c', 'd'],
        ['k i', 'x', '', 'l'],
        ['tek', '', '', ''],
    ]);
    expect(cells.slice(0, 4).map((cell) => getComputedStyle(cell).textAlign)).toEqual([
        'left',
        'left',
        'right',
        'center',
    ]);
    expect(getComputedStyle(element('td .fm-bold')).fontWeight).toBe('700');
    expect(getComputedStyle(element('td .fm-italic')).fontStyle).toBe('italic');
    expect(element('td .fm-code').textContent).toBe('x');
    expect(element('td .fm-link').textContent).toBe('l');
});

test('tabloya tıklamak imleci tıklanan harfe, boş hücrede hücrenin içine koyar', async () => {
    const source = '| Ad | Not |\n| - | - |\n| uzunca **bir** yazı | |';

    setTextOutside(source);

    const { left, top, height } = element('td .fm-bold').getBoundingClientRect();

    await mouse('mousePressed', left + 1, top + height / 2, 1);
    await mouse('mouseReleased', left + 1, top + height / 2, 0);
    expect(cursorPos()).toBe(source.indexOf('bir'));
    placeCursorAtEnd();
    await clickAt(element('td:nth-child(2)'));
    expect(cursorPos()).toBeGreaterThan(source.indexOf('yazı |') + 5);
    expect(cursorPos()).toBeLessThan(source.length);
});

test('tablodan çıkınca tablo geri gelir', () => {
    setText(`${TABLE}\n\nson`);
    placeCursor(3);
    expect(tableIsShown()).toBe(false);
    placeCursorAtEnd();
    expect(tableIsShown()).toBe(true);
});

test('oklar tablonun üstünden atlamaz', async () => {
    for (const gap of ['\n', '\n\n']) {
        const start = `bir iki${gap}`;

        setText(`${start}${TABLE}${gap === '\n' ? '\n\n' : gap}son satır`);

        const [first, last] = [1, 3].map(
            (row) => view.state.doc.lineAt(start.length).number + row - 1,
        );

        select(4);
        for (let line = 2; line <= first!; line++) await press('ArrowDown');
        expect(cursorLine()).toBe(first);
        expect(tableIsShown()).toBe(false);
        placeCursorAtEnd();
        expect(tableIsShown()).toBe(true);
        await press('ArrowUp');
        await press('ArrowUp');
        expect(cursorLine()).toBe(last);
        select(start.length - 1);
        await press('ArrowRight');
        expect(cursorPos()).toBe(start.length);
        select(start.length + TABLE.length + 1);
        await press('ArrowLeft');
        expect(cursorPos()).toBe(start.length + TABLE.length);
    }
});

test('oklar tablodan geçerken sütunu korur', async () => {
    const line = 'yeterince uzun metin';

    setText(`${line}\n\n| ${line} |\n| - |\n\n${line}`);
    select(12);

    const left = caretLeft();

    for (const [key, lines] of [
        ['ArrowDown', [2, 3, 4, 5, 6]],
        ['ArrowUp', [5, 4, 3, 2, 1]],
    ] as const) {
        for (const number of lines) {
            await press(key);
            expect(cursorLine()).toBe(number);
            if (lineText(number).includes(line)) {
                expect(Math.abs(caretLeft() - left)).toBeLessThan(12);
            }
        }
    }
});

test('belgenin ucundaki tabloya da okla girilir', async () => {
    setText(`${TABLE}\n\nson`);
    placeCursorAtEnd();
    await press('ArrowUp');
    await press('ArrowUp');
    expect(cursorLine()).toBe(3);
    setText(`bir\n\n${TABLE}`);
    select(0);
    await press('ArrowDown');
    await press('ArrowDown');
    expect(cursorLine()).toBe(3);
});

test('Shift ile oklar seçimi tabloya uzatır', async () => {
    setText(`bir\n\n${TABLE}\n\nson`);
    select(4);
    await userEvent.keyboard('{Shift>}{ArrowDown}{/Shift}');
    expect(view.state.selection.main.anchor).toBe(4);
    expect(cursorLine()).toBe(3);
    expect(tableIsShown()).toBe(false);
});

test('geniş tablo sayfayı yana taşırmaz', () => {
    const row = `|${' uzunca-bölünmez-kelime |'.repeat(12)}`;

    setTextOutside(`${row}\n|${' - |'.repeat(12)}\n${row}`);
    expect(view.scrollDOM.scrollWidth).toBe(view.scrollDOM.clientWidth);
    placeCursor(1);
    expect(lineHeight(1)).toBeLessThan(30);
    expect(view.scrollDOM.scrollWidth).toBe(view.scrollDOM.clientWidth);
});

test('görev kutusu satır boyunca ve en az 44 px genişlikte tıklanır', () => {
    setText('metin\n\n- [ ] iş\n  - [ ] iç');

    for (const [index, line] of [3, 4].entries()) {
        const box = view.contentDOM.querySelectorAll('.fm-task')[index]!;
        const { left, right, top, bottom, width, height } = box.getBoundingClientRect();
        const y = (top + bottom) / 2;

        expect(width).toBeGreaterThanOrEqual(44);
        expect(height).toBeCloseTo(17 * 1.7, 0);
        expect(right).toBeLessThanOrEqual(textRect(line).left);

        for (const x of [left + 1, right - 1]) {
            expect(document.elementFromPoint(x, y)!.closest('.fm-task')).toBe(box);
        }
    }
});

test('görev kutusu yazının x yüksekliğinin ortasındadır', () => {
    setText('- [ ] iş\n- [x] uzun\n\nmetin\n- [ ] bitişik');

    for (const line of [1, 2, 5]) {
        const { top, bottom } = lineElement(line)
            .querySelector('.fm-task rect')!
            .getBoundingClientRect();

        expect(Math.abs((top + bottom) / 2 - xHeightCenter(line))).toBeLessThan(1);
    }
});

test('Ctrl+Enter imlecin olduğu görevi değiştirir', async () => {
    const toggle = () => userEvent.keyboard('{Control>}{Enter}{/Control}');

    setText('- [ ] iş\n  - [X] iç\n\nmetin');
    select(8);
    await toggle();
    expect(lineText(1)).toBe('- [x] iş');
    expect(cursorPos()).toBe(8);
    placeCursor(2);
    await toggle();
    expect(lineText(2)).toBe('  - [ ] iç');
    await userEvent.keyboard('{Control>}z{/Control}');
    expect(lineText(2)).toBe('  - [X] iç');
    placeCursor(4);
    await toggle();
    expect(text()).not.toContain('[ ]');
});

test('bağlantı yalnızca Ctrl ile ve izin verilen adreste açılır', async () => {
    setTextOutside(LINK_KINDS);

    const [open, rejected] = [...view.contentDOM.querySelectorAll<HTMLElement>('.fm-link')];

    expect(colorOf(rejected!)).toBe(colorOf(open!));
    await userEvent.keyboard('{Control>}');
    await userEvent.click(open!);
    expect(handleOpen.mock.calls).toEqual([['https://b.c']]);
    await userEvent.click(rejected!);
    expect(handleOpen).toHaveBeenCalledTimes(1);
    expect(cursorPos()).toBe(view.state.doc.length);
    await userEvent.keyboard('{/Control}');
    await userEvent.click(open!);
    expect(handleOpen).toHaveBeenCalledTimes(1);
    expect(cursorLine()).toBe(1);
});

test('tablodaki bağlantı da Ctrl ile açılır', async () => {
    setTextOutside('| [a](https://b.c) |\n| - |');
    await userEvent.keyboard('{Control>}');
    await click('.fm-link');
    await userEvent.keyboard('{/Control}');
    expect(handleOpen.mock.calls).toEqual([['https://b.c']]);
    expect(tableIsShown()).toBe(true);
});

test('Ctrl basılıyken açılabilen bağlantının üstünde imleç eldir', async () => {
    setTextOutside(LINK_KINDS);

    const cursors = () =>
        [...view.contentDOM.querySelectorAll('.fm-link')].map(
            (link) => getComputedStyle(link).cursor,
        );

    expect(cursors()).toEqual(['auto', 'auto']);
    await userEvent.keyboard('{Control>}');
    expect(cursors()).toEqual(['pointer', 'auto']);
    await userEvent.keyboard('{/Control}');
    expect(cursors()).toEqual(['auto', 'auto']);
});

test('çizgi dışarıdayken ince çizgi, içerideyken soluk kaynaktır', () => {
    setText('bir\n\n---\n\n***\n\nson');

    for (const line of [3, 5]) {
        placeCursor(1);

        const height = lineHeight(line);
        const { color, backgroundImage } = getComputedStyle(lineElement(line));

        expect(color).toBe('rgba(0, 0, 0, 0)');
        expect(backgroundImage).toContain('rgb(227, 229, 233)');
        placeCursor(line);
        expect(colorOf(lineElement(line))).toBe('rgb(102, 108, 119)');
        expect(getComputedStyle(lineElement(line)).backgroundImage).toBe('none');
        expect(lineHeight(line)).toBe(height);
    }
});

test('satır içi işaretler görünürken satırlar dikeyde kaymaz', () => {
    setText('# a **b** `c`\n\na **b** `c` *d*\n\n- a `b`\n\n> a ~~b~~ `c`\n\nson');

    const plain = [1, 3, 5, 7].map(textTop);
    const heights = [1, 3, 5, 7].map(lineHeight);

    for (const line of [1, 3, 5, 7, 9]) {
        placeCursor(line);
        expect([1, 3, 5, 7].map(textTop)).toEqual(plain);
        expect([1, 3, 5, 7].map(lineHeight)).toEqual(heights);
    }
});

test('satır içi biçim satırı uzatmaz', () => {
    const lines = [1, 3, 5, 7];

    setText('# a\n\na\n\n- a\n\n> a\n\nson');

    const plain = lines.map(lineHeight);

    setText('# *a* **b** `c`\n\n*a* **b** `c`\n\n- *a* `b`\n\n> *a* ~~b~~ `c`\n\nson');
    expect(lines.map(lineHeight)).toEqual(plain);
});

test('titreyen tıklama metin seçmez', async () => {
    setText(`**bir** **iki** **üç** dört beş\n\nson\n\n${TABLE}\n\naltta kalan`);

    for (const [cursorAt, line] of [
        [text().length, 1],
        [text().indexOf('12'), 9],
    ] as const) {
        select(cursorAt);

        const { right, top, bottom } = textRect(line);
        const y = (top + bottom) / 2;

        await mouse('mousePressed', right - 10, y, 1);
        await mouse('mouseMoved', right - 9, y, 1);
        await mouse('mouseReleased', right - 9, y, 0);
        expect(view.state.selection.main.empty).toBe(true);
        expect(cursorLine()).toBe(line);
    }
});

test('dar pencerede kod ve tablo yana taşmaz', async () => {
    await page.viewport(400, 820);
    setTextOutside(`${TABLE}\n\n\`\`\`\n${'kod'.repeat(60)}\n\`\`\`\n\n**${'uzun'.repeat(30)}**`);
    expect(view.scrollDOM.scrollWidth).toBe(view.scrollDOM.clientWidth);
    expect(pageScrollWidth()).toBe(400);
    await page.viewport(1200, 820);
});
