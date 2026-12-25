import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { tauriBackend } from '~/utils/backend';
import type { Backend, HtmlOptions, RecoveryDoc, Settings } from '~/utils/backend';

const PATH = 'C:\\Notlar\\Not.md';
const MARGINS = { top: 1, right: 2, bottom: 3, left: 4 };
const HTML: HtmlOptions = { margins: MARGINS, textWidth: 'narrow', fontPx: 14 };
const SETTINGS: Settings = {
    theme: 'dark',
    lastFolder: null,
    lastFile: PATH,
    sidebarOpen: true,
    sidebarTab: 'outline',
    window: { x: -8, y: 4, width: 900, height: 700, maximized: false },
    exportPdf: { paper: 'a4', landscape: true, margins: MARGINS, fontPt: 11, pageNumbers: true },
    exportHtml: HTML,
};
const COPY: RecoveryDoc = {
    id: 'a-1',
    path: null,
    name: 'Adsız',
    text: 'a',
    eol: 'lf',
    bom: false,
    version: null,
};

const invoke = vi.fn(async (..._args: unknown[]) => 'yanıt');

beforeEach(() => {
    const metadata = { currentWindow: { label: 'main' } };

    vi.stubGlobal('window', { __TAURI_INTERNALS__: { invoke, metadata } });
});

afterEach(() => {
    vi.unstubAllGlobals();
    invoke.mockClear();
});

type Call = (backend: Backend) => Promise<unknown>;
type WindowCall = 'show' | 'minimize' | 'toggleMaximize' | 'isMaximized' | 'close' | 'destroy';

const toCamelCase = (command: string) =>
    command.replace(/_(.)/, (_match, letter: string) => letter.toUpperCase()) as WindowCall;

test.each<[string, Call, Record<string, unknown>]>([
    ['pick_file', (backend) => backend.pickFile(), {}],
    ['pick_folder', (backend) => backend.pickFolder(), {}],
    [
        'pick_save_path',
        (backend) => backend.pickSavePath('Not.md', 'C:\\Notlar', 'md'),
        { suggested: 'Not.md', folder: 'C:\\Notlar', kind: 'md' },
    ],
    ['read_file', (backend) => backend.readFile(PATH), { path: PATH }],
    ['file_version', (backend) => backend.fileVersion(PATH), { path: PATH }],
    [
        'save_file',
        (backend) =>
            backend.saveFile({ path: PATH, text: 'a', eol: 'crlf', bom: true, expected: null }),
        { path: PATH, text: 'a', eol: 'crlf', bom: true, expected: null },
    ],
    [
        'open_link',
        (backend) => backend.openLink('https://example.org'),
        { url: 'https://example.org' },
    ],
    ['reveal', (backend) => backend.reveal(PATH), { path: PATH }],
    ['list_folder', (backend) => backend.listFolder('C:\\Notlar'), { path: 'C:\\Notlar' }],
    ['load_settings', (backend) => backend.loadSettings(), {}],
    ['save_settings', (backend) => backend.saveSettings(SETTINGS), { settings: SETTINGS }],
    ['recovery_write', (backend) => backend.recoveryWrite(COPY), { doc: COPY }],
    ['recovery_list', (backend) => backend.recoveryList(), {}],
    ['recovery_remove', (backend) => backend.recoveryRemove('a-1'), { id: 'a-1' }],
    ['window_box', (backend) => backend.window.box(), {}],
    ...['show', 'minimize', 'toggle_maximize', 'is_maximized', 'close', 'destroy'].map(
        (command): [string, Call, Record<string, unknown>] => [
            `plugin:window|${command}`,
            (backend) => backend.window[toCamelCase(command)](),
            { label: 'main' },
        ],
    ),
    [
        'render_export',
        (backend) => backend.renderExport('a', 'Not', { format: 'html', ...HTML }),
        { text: 'a', title: 'Not', options: { format: 'html', ...HTML } },
    ],
    [
        'export_file',
        (backend) =>
            backend.exportFile({
                text: 'a',
                title: 'Not',
                options: { format: 'pdf', ...SETTINGS.exportPdf },
                path: PATH,
            }),
        {
            text: 'a',
            title: 'Not',
            options: { format: 'pdf', ...SETTINGS.exportPdf },
            path: PATH,
        },
    ],
    ['take_launch_paths', (backend) => backend.takeLaunchPaths(), {}],
])('%s komutu adı ve bağımsız değişkenleriyle çağrılır', async (command, call, args) => {
    expect(await call(tauriBackend)).toBe('yanıt');
    expect(invoke).toHaveBeenCalledExactlyOnceWith(command, args, undefined);
});

test('soru için pencere simge durumundan çıkar ve öne gelir', async () => {
    await tauriBackend.window.focus();

    expect(invoke.mock.calls.map(([command]) => command)).toEqual([
        'plugin:window|unminimize',
        'plugin:window|set_focus',
    ]);
});

test('ikinci açılış olayı yol taşımaz, yalnızca haber verir', async () => {
    const transformCallback = vi.fn((_callback: (event: unknown) => void) => 7);
    const handler = vi.fn();

    vi.stubGlobal('window', { __TAURI_INTERNALS__: { invoke, transformCallback } });
    await tauriBackend.onOpenPaths(handler);

    expect(invoke.mock.lastCall!.slice(0, 2)).toEqual([
        'plugin:event|listen',
        { event: 'open-paths', target: { kind: 'Any' }, handler: 7 },
    ]);

    transformCallback.mock.lastCall![0]({ event: 'open-paths', id: 1, payload: [PATH] });
    expect(handler).toHaveBeenCalledExactlyOnceWith();
});
