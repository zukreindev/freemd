import { redo, undo } from '@codemirror/commands';
import { EditorView } from '@codemirror/view';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { cdp, userEvent } from 'vitest/browser';
import { createEditor } from '~/editor/setup';
import type { EditorHandle } from '~/editor/setup';
import { compose, loadFonts, measured, press } from './editor';

const STATS_DELAY_MS = 150;
const FADE_HEIGHT = 28;
const WARM_UP_COUNT = 10;
const MARKED = '**uzun** **metin** *içinde* `birkaç` kelime ve sonu';

const events = { onChange: vi.fn(), onStats: vi.fn(), onOpenLink: vi.fn() };

let parent: HTMLElement;
let editor: EditorHandle;
let view: EditorView;

const text = () => view.state.doc.toString();
const type = (letters: string) => userEvent.keyboard(letters);
const line = () => view.contentDOM.querySelector<HTMLElement>('.cm-line')!;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const selectedText = () => {
    const { from, to } = view.state.selection.main;

    return view.state.sliceDoc(from, to);
};

const show = (id: string, source: string) => {
    editor.show(id, source);
    editor.focus();
};

const paste = (source: string) => {
    const clipboardData = new DataTransfer();

    clipboardData.setData('text/plain', source);
    view.contentDOM.dispatchEvent(
        new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }),
    );
};

const pointOf = (position: number) => {
    const { left, top, bottom } = view.coordsAtPos(position, 1)!;

    return [left + 2, (top + bottom) / 2] as const;
};

const mouse = (type: string, [x, y]: readonly [number, number], clickCount: number) =>
    cdp().send('Input.dispatchMouseEvent', {
        type: type as 'mousePressed',
        x,
        y,
        button: 'left',
        buttons: type === 'mouseReleased' ? 0 : 1,
        clickCount,
    });

const clickTimes = async (point: readonly [number, number], count: number) => {
    for (let i = 1; i <= count; i++) {
        await mouse('mousePressed', point, i);
        await mouse('mouseReleased', point, i);
        await new Promise(requestAnimationFrame);
    }
};

const caretGap = async () => {
    await measured(view);

    const { bottom } = view.scrollDOM.getBoundingClientRect();

    return bottom - view.coordsAtPos(view.state.selection.main.head)!.bottom;
};

const styleOf = (letter: string) => {
    const walker = document.createTreeWalker(view.contentDOM, NodeFilter.SHOW_TEXT);

    while (!walker.nextNode()!.nodeValue!.includes(letter));

    const { fontStyle, fontWeight } = getComputedStyle(walker.currentNode.parentElement!);

    return [Number(fontWeight) > 600 && 'kalın', fontStyle === 'italic' && 'eğik'].filter(Boolean);
};

const mixedDocument = (size: number) => {
    const sections: string[] = [];

    for (let i = 0, length = 0; length < size; i++) {
        const section = [
            `## Bölüm ${i}`,
            `Bir **kalın** ve *eğik* söz, \`kod\` ile [bağlantı](https://a.b/${i}) içeren paragraf.`,
            '- ilk madde\n- ikinci **madde**\n  - iç madde\n- [x] görev',
            '| Ad | Sayı |\n| --- | ---: |\n| un | 450 |\n| su | 360 |',
            '```js\nconst a = "b"; // c\n```',
            '> Alıntı satırı\n> ikinci satır',
        ].join('\n\n');

        sections.push(section);
        length += section.length + 2;
    }

    return sections.join('\n\n');
};

const averageInsertMs = async (source: string, count: number) => {
    show('büyük', source);
    // code is colored once its language is loaded, until then the parser starts over again
    await expect.poll(() => view.contentDOM.querySelector('.fm-keyword')).not.toBeNull();

    const middle = view.state.doc.lineAt(source.length / 2).to;

    const insertMs = () => {
        const start = performance.now();

        view.dispatch({ ...view.state.replaceSelection('a'), userEvent: 'input.type' });
        view.contentDOM.getBoundingClientRect();

        return performance.now() - start;
    };

    view.dispatch({ selection: { anchor: middle }, scrollIntoView: true });
    view.coordsAtPos(middle);

    // the first letters also wait for the browser to compile the code
    for (let i = 0; i < WARM_UP_COUNT; i++) insertMs();

    return Array.from({ length: count }, insertMs).reduce((sum, ms) => sum + ms) / count;
};

beforeAll(loadFonts);
beforeEach(() => {
    for (const handler of Object.values(events)) handler.mockClear();

    parent = document.createElement('div');
    parent.style.height = '600px';
    document.body.append(parent);
    editor = createEditor(parent, events);
    view = EditorView.findFromDOM(parent)!;
});
afterEach(() => {
    editor.destroy();
    parent.remove();
});

test('geçmiş belge başınadır', async () => {
    show('a', 'bir');
    await type('X');
    show('b', 'iki');
    show('a', 'Xbir');
    undo(view);
    expect(text()).toBe('bir');
    show('b', 'iki');
    expect(undo(view)).toBe(false);
});

test('1 MB belgede tek harf ortalama 30 ms altında', async () => {
    expect(await averageInsertMs(mixedDocument(1_000_000), 20)).toBeLessThan(30);
});

test('belgeye dönünce imleç ve kaydırma yerindedir', async () => {
    const long = 'metin\n\n'.repeat(300);

    show('a', long);
    view.dispatch({ selection: { anchor: 1400 }, scrollIntoView: true });
    await expect.poll(() => view.scrollDOM.scrollTop).toBeGreaterThan(1000);

    const { top } = view.coordsAtPos(1400)!;

    show('b', long);
    await wait(50);
    expect(view.scrollDOM.scrollTop).toBe(0);
    show('a', long);
    await expect.poll(() => view.coordsAtPos(1400)?.top).toBeCloseTo(top, 0);
    expect(view.state.selection.main.head).toBe(1400);
});

test('farklı metin geri alınabilen en küçük değişiklik olarak gelir', async () => {
    show('a', 'bir iki üç');
    view.dispatch({ selection: { anchor: 9 } });
    editor.show('a', 'bir üç');
    expect(text()).toBe('bir üç');
    expect(view.state.selection.main.head).toBe(5);
    expect(events.onChange).not.toHaveBeenCalled();
    undo(view);
    expect(text()).toBe('bir iki üç');
    expect(events.onChange.mock.calls).toEqual([['a', 'bir iki üç']]);
});

test('unutulan belge yeniden açılınca geçmişi ve imleci yoktur', async () => {
    show('a', 'bir');
    await type('X');
    editor.forget('a');
    show('b', '');
    show('a', 'Xbir');
    expect(undo(view)).toBe(false);
    expect(view.state.selection.main.head).toBe(0);
});

test('metin her zaman tek satır sonuyla tutulur ve bildirilir', async () => {
    show('a', 'a\r\nb\r\n');
    expect(text()).toBe('a\nb\n');
    editor.show('a', 'a\r\nb\r\n');
    expect(events.onChange).not.toHaveBeenCalled();
    paste('c\r\nd');
    expect(events.onChange.mock.calls).toEqual([['a', 'c\nda\nb\n']]);
});

test('açılan belgede imleç işaretin içinde değil, metnin başındadır', async () => {
    show('a', '# Baş');
    await type('X');
    expect(text()).toBe('# XBaş');
});

test('sayım gösterince bir kez, sonra en çok 150 ms arayla ve son hâliyle gelir', async () => {
    show('a', '# Bir\n\n');
    await expect.poll(() => events.onStats.mock.calls).toHaveLength(1);
    expect(events.onStats).toHaveBeenLastCalledWith({
        words: 1,
        headings: [{ level: 1, text: 'Bir', pos: 0 }],
        active: 0,
    });
    await wait(STATS_DELAY_MS * 2);
    expect(events.onStats).toHaveBeenCalledTimes(1);

    const start = performance.now();

    for (let i = 0; i < 40; i++) {
        view.dispatch(view.state.replaceSelection('a '));
        await wait(10);
    }

    const elapsed = performance.now() - start;

    await wait(STATS_DELAY_MS * 2);
    expect(events.onStats.mock.lastCall![0].words).toBe(41);
    expect(events.onStats.mock.calls.length).toBeLessThanOrEqual(
        Math.ceil(elapsed / STATS_DELAY_MS) + 2,
    );
});

test('kapanan editör sayım göndermez', async () => {
    show('a', 'bir');
    editor.destroy();
    await wait(STATS_DELAY_MS * 2);
    expect(events.onStats).not.toHaveBeenCalled();
});

test('başlığa gidince satır üst üçte birdedir ve imleç metnin başındadır', async () => {
    const doc = `${'metin\n\n'.repeat(200)}## Hedef\n\n${'metin\n\n'.repeat(200)}`;
    const pos = doc.indexOf('##');

    editor.show('a', doc);
    editor.goTo(pos);
    expect(view.state.selection.main.head).toBe(pos + 3);
    expect(view.hasFocus).toBe(true);
    await expect.poll(() => view.coordsAtPos(pos + 3)?.top).toBeDefined();
    await wait(50);

    const { top, height } = view.scrollDOM.getBoundingClientRect();
    const offset = view.coordsAtPos(pos + 3)!.top - top;

    expect(offset).toBeGreaterThan(20);
    expect(offset).toBeLessThan(height / 3);
});

test('alçak bölmede de başlık üst üçte birdedir', async () => {
    const doc = `${'metin\n\n'.repeat(200)}## Hedef\n\n${'metin\n\n'.repeat(200)}`;

    parent.style.height = '300px';
    editor.show('a', doc);
    await measured(view);
    editor.goTo(doc.indexOf('##'));
    await measured(view);

    const { top } = view.scrollDOM.getBoundingClientRect();
    const offset = view.coordsAtPos(view.state.selection.main.head)!.top - top;

    expect(offset).toBeGreaterThan(20);
    expect(offset).toBeLessThan(100);
});

test('imleç alttaki solmanın içinde kalmaz', async () => {
    const doc = 'metin\n\n'.repeat(100);

    show('a', doc);
    view.dispatch({ selection: { anchor: doc.length }, scrollIntoView: true });

    for (const key of [
        'a',
        '{Enter}',
        'b',
        '{Enter}',
        '{Enter}',
        '- c',
        '{Enter}',
        '{Backspace}',
    ]) {
        await type(key);
        expect(await caretGap()).toBeGreaterThanOrEqual(FADE_HEIGHT);
    }

    await userEvent.keyboard('{Control>}{Home}{/Control}');
    await measured(view);
    expect(view.scrollDOM.scrollTop).toBe(0);
    undo(view);
    expect(await caretGap()).toBeGreaterThanOrEqual(FADE_HEIGHT);
    expect(view.scrollDOM.scrollTop).toBeGreaterThan(1000);
});

test('aşağı ok her satırda imleci solmanın üstünde tutar', async () => {
    show('a', mixedDocument(3000));

    for (let i = 0; i < 60; i++) {
        await press('ArrowDown');
        expect(await caretGap()).toBeGreaterThanOrEqual(FADE_HEIGHT);
    }

    expect(view.scrollDOM.scrollTop).toBeGreaterThan(500);
});

test('Ctrl+Home ilk satırı üstündeki boşlukla gösterir', async () => {
    for (const start of [
        '# Baş',
        '## Baş',
        'Baş\n===',
        '> söz',
        '- a',
        '```\na\n```',
        '---\nx: 1\n---',
        '| a |\n| - |',
    ]) {
        show(start, `${start}\n\n${'metin\n\n'.repeat(100)}`);
        await userEvent.keyboard('{Control>}{End}{/Control}');
        await measured(view);
        expect(view.scrollDOM.scrollTop).toBeGreaterThan(1000);
        await userEvent.keyboard('{Control>}{Home}{/Control}');
        await measured(view);
        expect(view.scrollDOM.scrollTop).toBe(0);
    }
});

test('kenara yakın basılı tutmak metni kaydırmaz', async () => {
    show('a', 'metin\n\n'.repeat(100));
    view.dispatch({ effects: EditorView.scrollIntoView(400, { y: 'center' }) });
    await measured(view);

    const { scrollTop } = view.scrollDOM;
    const { left, top, bottom } = view.contentDOM.getBoundingClientRect();
    const pane = view.scrollDOM.getBoundingClientRect();
    const x = left + 80;

    expect(top).toBeLessThan(pane.top);
    expect(bottom).toBeGreaterThan(pane.bottom);

    for (const y of [pane.top + 15, pane.bottom - 15]) {
        await mouse('mousePressed', [x, y], 1);
        await mouse('mouseMoved', [x + 3, y], 1);
        await wait(200);
        await mouse('mouseReleased', [x + 3, y], 1);
        expect(view.scrollDOM.scrollTop).toBe(scrollTop);
    }
});

test('üst kenara yakın tıklayıp yazmak metni kaydırmaz', async () => {
    show('a', 'metin\n\n'.repeat(100));
    view.dispatch({ effects: EditorView.scrollIntoView(400, { y: 'center' }) });
    await measured(view);

    const { scrollTop } = view.scrollDOM;
    const pane = view.scrollDOM.getBoundingClientRect();

    await clickTimes([view.contentDOM.getBoundingClientRect().left + 80, pane.top + 35], 1);
    await type('a');
    await measured(view);
    expect(view.scrollDOM.scrollTop).toBe(scrollTop);
});

test('kaydırma çubuğu çıkınca metin yana oynamaz', async () => {
    show('a', '# Baş');

    const { scrollDOM } = view;
    const lineLeft = () => line().getBoundingClientRect().left;
    const before = lineLeft();

    expect(scrollDOM.scrollHeight).toBe(scrollDOM.clientHeight);
    editor.show('a', `# Baş\n\n${'metin\n\n'.repeat(100)}`);
    await measured(view);
    expect(scrollDOM.scrollHeight).toBeGreaterThan(scrollDOM.clientHeight);
    expect(scrollDOM.offsetWidth).toBeGreaterThan(scrollDOM.clientWidth);
    expect(lineLeft()).toBe(before);
});

test('400 px genişlikte hiçbir şey yana taşmaz', async () => {
    parent.style.width = '400px';
    show('a', `${mixedDocument(2000)}\n\n\`\`\`\n${'x'.repeat(200)}\n\`\`\`\n\n${'y'.repeat(200)}`);

    for (const place of [0, text().length]) {
        view.dispatch({ selection: { anchor: place }, scrollIntoView: true });
        await measured(view);
        expect(view.scrollDOM.offsetWidth).toBe(400);
        expect(view.scrollDOM.scrollWidth).toBe(view.scrollDOM.clientWidth);
        expect(parent.scrollWidth).toBe(400);
    }
});

test('editörün adı vardır, yazım denetimi ve düzeltme kapalıdır', () => {
    show('a', '');

    const { ariaLabel, spellcheck } = view.contentDOM;

    expect({ ariaLabel, spellcheck }).toEqual({ ariaLabel: 'Belge', spellcheck: false });
    expect(view.contentDOM.getAttribute('autocorrect')).toBe('off');
});

test('ipucu yalnızca boş belgede görünür ve metne girmez', async () => {
    const hint = () => {
        const mark = line().querySelector('.fm-mark');

        return [
            mark && getComputedStyle(mark, '::before').content,
            getComputedStyle(line(), '::after').content.split(' / ')[0],
        ];
    };

    editor.show('a', '');
    expect(hint()).toEqual(['"#"', '"Başlık"']);
    editor.focus();
    expect(hint()).toEqual(['"#"', '"Başlık"']);
    expect(text()).toBe('');
    await type('D');
    expect(hint()).toEqual(['"#"', 'none']);
    await press('Backspace');
    await press('Backspace');
    expect(hint()).toEqual(['"#"', '"Başlık"']);
    await type('-');
    expect(hint()).toEqual(['"-"', 'none']);
});

test('ilk harf yazılınca hiçbir şey yerinden oynamaz', async () => {
    const places = () => {
        const { left, top, bottom } = view.coordsAtPos(view.state.doc.length, 1)!;
        const mark = line().querySelector('.fm-mark')!.getBoundingClientRect();
        const { height } = line().getBoundingClientRect();

        return { top, bottom, height, left, mark: mark.toJSON() };
    };

    show('a', '');

    const { left, ...before } = places();

    await type('D');
    expect(text()).toBe('# D');

    const { left: leftAfter, ...after } = places();

    expect(after).toEqual(before);
    expect(view.coordsAtPos(2, 1)!.left).toBe(left);
    expect(leftAfter).toBeGreaterThan(left);
});

test('ilk harf olarak yazılan birleşik harf bölünmez ve başlık olur', async () => {
    for (const steps of [
        ['^', 'â'],
        ['`', 'à'],
        ['k', 'ka', 'か'],
    ]) {
        const handleStart = vi.fn();

        view.contentDOM.addEventListener('compositionstart', handleStart);
        show(steps.join(), '');
        await compose(steps);
        expect(text()).toBe(`# ${steps.at(-1)}`);
        expect(handleStart).toHaveBeenCalledTimes(1);
        undo(view);
        expect(text()).toBe('');
        redo(view);
        await type('b');
        expect(text()).toBe(`# ${steps.at(-1)}b`);
        while (undo(view));
        expect(text()).toBe('');
        while (redo(view));
        expect(text()).toBe(`# ${steps.at(-1)}b`);
        view.contentDOM.removeEventListener('compositionstart', handleStart);
    }
});

test('birleşik ilk harf yazılırken de başlık gibi durur', async () => {
    const look = () => {
        const { top, bottom } = view.coordsAtPos(view.state.doc.length, 1)!;
        const mark = line().querySelector('.fm-mark')!.getBoundingClientRect();
        const { fontSize, fontWeight } = getComputedStyle(line());

        return { top, bottom, mark: mark.toJSON(), fontSize, fontWeight };
    };

    show('a', '');

    const before = look();

    for (const step of ['^', '`']) {
        await cdp().send('Input.imeSetComposition', {
            text: step,
            selectionStart: 1,
            selectionEnd: 1,
        });
        expect(text()).toBe(step);
        expect(look()).toEqual(before);
    }

    await cdp().send('Input.insertText', { text: '`' });
    expect(text()).toBe('`');
    expect(line().querySelector('.fm-mark')).toBeNull();
});

test('çift tıklama işaretler metni itse de ilk basılan kelimeyi seçer', async () => {
    const doc = `${MARKED}\n\nson`;

    for (const word of ['uzun', 'metin', 'içinde', 'birkaç', 'kelime', 'sonu']) {
        show(word, doc);
        view.dispatch({ selection: { anchor: doc.length } });

        const point = pointOf(doc.indexOf(word) + 1);

        await clickTimes(point, 2);
        expect(selectedText()).toBe(word);
    }
});

test('çift tıklayıp sürüklemek kelime kelime seçer', async () => {
    show('a', 'bir iki üç dört');

    const point = pointOf(5);

    await clickTimes(point, 1);
    await mouse('mousePressed', point, 2);
    await mouse('mouseMoved', [point[0] + 1, point[1]], 2);
    expect(selectedText()).toBe('iki');
    await mouse('mouseMoved', pointOf(9), 2);
    expect(selectedText()).toBe('iki üç');
    await mouse('mouseMoved', pointOf(1), 2);
    expect(selectedText()).toBe('bir iki');
    expect(view.state.selection.main.head).toBe(0);
    await mouse('mouseReleased', pointOf(1), 2);
});

test('üç tıklama satırın yalnızca metnini seçer', async () => {
    const doc = '## Bir **iki**\n\n- [ ] üç\n> dört\n\n```\n  beş\n```';

    for (const [word, whole] of [
        ['iki', 'Bir **iki**'],
        ['üç', 'üç'],
        ['dört', 'dört'],
        ['beş', '  beş'],
    ] as const) {
        show(word, doc);
        view.dispatch({ selection: { anchor: doc.length } });
        await clickTimes(pointOf(doc.indexOf(word) + 1), 3);
        expect(selectedText()).toBe(whole);
    }

    show('a', doc);
    await clickTimes(pointOf(4), 3);
    await type('X');
    expect(view.state.doc.line(1).text).toBe('## X');
});

test('Ctrl+B yalnızca metni değiştirir, sayfanın kendi kalın yazısı çalışmaz', async () => {
    show('a', 'bir');
    await userEvent.keyboard('{Control>}b{/Control}');
    expect(text()).toBe('**bir**');
    show('b', '```\nbir\n```');
    view.dispatch({ selection: { anchor: 6 } });
    await userEvent.keyboard('{Control>}b{/Control}{Control>}i{/Control}');
    expect(text()).toBe('```\nbir\n```');
    expect(view.contentDOM.querySelector('b, i')).toBeNull();
});

test('Ctrl+B ve Ctrl+I yazarken biçimi açar ve bitirir', async () => {
    const [bold, italic] = ['{Control>}b{/Control}', '{Control>}i{/Control}'];

    show('a', 'x ');
    await press('End');
    await type(`${bold}kelime${bold} devam`);
    expect(text()).toBe('x **kelime** devam');
    show('b', 'x ');
    await press('End');
    await type(`${bold}${italic}A${italic} B${bold} C`);
    expect(text()).toBe('x ***A* B** C');
    expect(['A', 'B', 'C'].map(styleOf)).toEqual([['kalın', 'eğik'], ['kalın'], []]);
    show('c', 'x ');
    await press('End');
    await type(`${bold}${italic}A${bold} B${italic} C`);
    expect(text()).toBe('x ***A** B* C');
    expect(['A', 'B', 'C'].map(styleOf)).toEqual([['kalın', 'eğik'], ['eğik'], []]);
    show('d', 'x ');
    await press('End');
    await type(`${bold}A ${bold}B`);
    expect(text()).toBe('x **A** B');
});

test('gizli işaretlerin arkasındaki imlecin yazdığı harf düzdür', async () => {
    const doc = 'ilk\n\nson ***kelime***';

    show('a', doc);
    await userEvent.keyboard('{Control>}{End}{/Control}');
    await type('X');
    expect(text()).toBe(`${doc}X`);
    expect(styleOf('X')).toEqual([]);
    show('b', doc);
    await userEvent.keyboard('{Control>}{End}b{/Control}');
    await type('X');
    expect(text()).toBe('ilk\n\nson ***kelime*X**');
    expect(styleOf('X')).toEqual(['kalın']);
});

test('kodda Shift+Tab odağı editörde tutar', async () => {
    show('a', '```\n    a\n```');
    view.dispatch({ selection: { anchor: 9 } });
    await userEvent.tab({ shift: true });
    expect(text()).toBe('```\na\n```');
    await userEvent.tab({ shift: true });
    expect(view.hasFocus).toBe(true);
    await type('b');
    expect(text()).toBe('```\nab\n```');
});

test('liste ve kod dışında Tab odağı editörden çıkarır', async () => {
    const button = document.createElement('button');

    parent.after(button);
    show('a', '- a\n- b\n\nmetin');
    view.dispatch({ selection: { anchor: 7 } });
    await userEvent.tab();
    expect(text()).toBe('- a\n  - b\n\nmetin');
    expect(view.hasFocus).toBe(true);
    view.dispatch({ selection: { anchor: text().length } });
    await userEvent.tab();
    expect(view.hasFocus).toBe(false);
    expect(document.activeElement).toBe(button);
    button.remove();
});

test('bağlantı Ctrl ile tıklanınca adresi bildirilir', async () => {
    show('a', '[a](https://b.c)\n\nson');
    view.dispatch({ selection: { anchor: text().length } });
    await userEvent.keyboard('{Control>}');
    await userEvent.click(view.contentDOM.querySelector('.fm-link')!);
    await userEvent.keyboard('{/Control}');
    expect(events.onOpenLink.mock.calls).toEqual([['https://b.c']]);
});
