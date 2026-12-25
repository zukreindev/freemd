import { vi } from 'vitest';
import type { Mock } from 'vitest';
import type {
    AppError,
    Backend,
    Entry,
    Eol,
    FileDoc,
    Folder,
    RecoveryDoc,
    Settings,
    WindowBox,
} from '~/utils/backend';

const MARGINS = { top: 20, right: 20, bottom: 20, left: 20 };
export const SETTINGS: Settings = {
    theme: 'system',
    lastFolder: null,
    lastFile: null,
    sidebarOpen: false,
    sidebarTab: 'files',
    window: null,
    exportPdf: {
        paper: 'a4',
        landscape: false,
        margins: MARGINS,
        fontPt: 11,
        pageNumbers: true,
    },
    exportHtml: { margins: MARGINS, textWidth: 'medium', fontPx: 17 },
};
export const WINDOW_BOX: WindowBox = { x: 10, y: 20, width: 1200, height: 820, maximized: false };

type DiskFile = { path: string; text: string; eol: Eol; bom: boolean };

export const errorOf = (kind: Exclude<AppError['kind'], 'other'>): AppError => ({ kind, path: '' });

const versionOf = ({ text, eol, bom }: Omit<DiskFile, 'path'>) => `${eol} ${bom} ${text}`;

const unused = () => Promise.reject(new Error('unused command'));

const createWindow = () => {
    let handleClose = () => {};

    const appWindow = {
        box: vi.fn(async () => WINDOW_BOX),
        show: vi.fn(async () => {}),
        focus: vi.fn(async () => {}),
        minimize: vi.fn(async () => {}),
        toggleMaximize: vi.fn(async () => {}),
        isMaximized: vi.fn(async () => false),
        close: vi.fn(async () => handleClose()),
        destroy: vi.fn(async () => {}),
        onCloseRequest: vi.fn(async (handler: () => void) => {
            handleClose = handler;
        }),
    } satisfies Backend['window'];

    return appWindow;
};

export const createDisk = () => {
    const files = new Map<string, DiskFile>();
    const copies = new Map<string, RecoveryDoc>();

    // windows finds a file under any spelling, the back end answers with the real one
    const fileAt = (path: string) => files.get(path.toLowerCase());

    const put = (path: string, text: string, { eol = 'lf' as Eol, bom = false } = {}) => {
        files.set(path.toLowerCase(), { path, text, eol, bom });
    };

    const remove = (path: string) => {
        files.delete(path.toLowerCase());
    };

    const read = (path: string): FileDoc => {
        const file = fileAt(path);

        if (!file) throw errorOf('notFound');

        return { ...file, name: file.path.split('\\').at(-1)!, version: versionOf(file) };
    };

    const list = (folder: string) => {
        const entries = new Map<string, Entry>();

        for (const { path } of files.values()) {
            if (!path.startsWith(`${folder}\\`)) continue;

            const [name, ...rest] = path.slice(folder.length + 1).split('\\');

            entries.set(name!, { name: name!, path: `${folder}\\${name}`, isDir: rest.length > 0 });
        }

        if (!entries.size) throw errorOf('notFound');

        return [...entries.values()].sort(
            (a, b) => Number(b.isDir) - Number(a.isDir) || a.name.localeCompare(b.name, 'tr'),
        );
    };

    const backend = {
        pickFile: vi.fn(async (): Promise<FileDoc | null> => null),
        pickFolder: vi.fn(async (): Promise<Folder | null> => null),
        pickSavePath: vi.fn(
            async (..._args: Parameters<Backend['pickSavePath']>): Promise<string | null> => null,
        ),
        readFile: vi.fn(async (path: string) => read(path)),
        fileVersion: vi.fn(async (path: string) => {
            const file = fileAt(path);

            return file ? versionOf(file) : null;
        }),
        saveFile: vi.fn(
            async ({ path, text, eol, bom, expected }: Parameters<Backend['saveFile']>[0]) => {
                const file = fileAt(path);

                if (expected !== null && (!file || versionOf(file) !== expected)) {
                    throw errorOf('changedOnDisk');
                }

                put(file?.path ?? path, text, { eol, bom });

                return versionOf({ text, eol, bom });
            },
        ),
        openLink: vi.fn(async (_url: string) => {}),
        reveal: unused,
        listFolder: vi.fn(async (path: string) => list(path)),
        loadSettings: vi.fn(async (): Promise<Settings> => structuredClone(SETTINGS)),
        saveSettings: vi.fn(async (_settings: Settings) => {}),
        recoveryWrite: vi.fn(async (doc: RecoveryDoc) => {
            copies.set(doc.id, doc);
        }),
        recoveryList: vi.fn(async () => [...copies.values()]),
        recoveryRemove: vi.fn(async (id: string) => {
            copies.delete(id);
        }),
        renderExport: unused,
        exportFile: unused,
        window: createWindow(),
    } satisfies Backend;

    const hold = (
        command: 'pickSavePath' | 'readFile' | 'fileVersion' | 'saveFile' | 'recoveryWrite',
    ) => {
        const mock = backend[command] as Mock<(...args: unknown[]) => Promise<unknown>>;
        const { promise, resolve } = Promise.withResolvers<null>();

        mock.mockImplementationOnce(async (...args) => {
            await promise;

            return mock.getMockImplementation()!(...args);
        });

        return () => resolve(null);
    };

    return { files, copies, backend, fileAt, put, remove, read, hold };
};
