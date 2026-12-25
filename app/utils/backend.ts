import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';

export type AppError =
    | { kind: 'notFound' | 'denied' | 'notUtf8' | 'changedOnDisk' | 'notAllowed'; path: string }
    | { kind: 'other'; message: string };

export type Eol = 'lf' | 'crlf';

export type FileDoc = {
    path: string;
    name: string;
    text: string;
    eol: Eol;
    bom: boolean;
    version: string;
};

export type Folder = { path: string; name: string };

export type Entry = { name: string; path: string; isDir: boolean };

export type SaveKind = 'md' | 'pdf' | 'html';

export type SaveRequest = {
    path: string;
    text: string;
    eol: Eol;
    bom: boolean;
    expected: string | null;
};

export type RecoveryDoc = {
    id: string;
    path: string | null;
    name: string;
    text: string;
    eol: Eol;
    bom: boolean;
    version: string | null;
};

export type Margins = { top: number; right: number; bottom: number; left: number };

export type PdfOptions = {
    paper: 'a4' | 'a5' | 'letter';
    landscape: boolean;
    margins: Margins;
    fontPt: number;
    pageNumbers: boolean;
};

export type HtmlOptions = {
    margins: Margins;
    textWidth: 'narrow' | 'medium' | 'full';
    fontPx: number;
};

export type ExportOptions = ({ format: 'pdf' } & PdfOptions) | ({ format: 'html' } & HtmlOptions);

export type ExportRequest = {
    text: string;
    title: string;
    options: ExportOptions;
    path: string;
};

export type WindowBox = {
    x: number;
    y: number;
    width: number;
    height: number;
    maximized: boolean;
};

export type Settings = {
    theme: 'system' | 'light' | 'dark';
    lastFolder: string | null;
    lastFile: string | null;
    sidebarOpen: boolean;
    sidebarTab: 'files' | 'outline';
    window: WindowBox | null;
    exportPdf: PdfOptions;
    exportHtml: HtmlOptions;
};

export interface AppWindow {
    box(): Promise<WindowBox>;
    show(): Promise<void>;
    focus(): Promise<void>;
    minimize(): Promise<void>;
    toggleMaximize(): Promise<void>;
    isMaximized(): Promise<boolean>;
    close(): Promise<void>;
    destroy(): Promise<void>;
    onCloseRequest(handler: () => void): Promise<void>;
}

export interface Backend {
    pickFile(): Promise<FileDoc | null>;
    pickFolder(): Promise<Folder | null>;
    pickSavePath(suggested: string, folder: string | null, kind: SaveKind): Promise<string | null>;
    readFile(path: string): Promise<FileDoc>;
    fileVersion(path: string): Promise<string | null>;
    saveFile(request: SaveRequest): Promise<string>;
    openLink(url: string): Promise<void>;
    reveal(path: string): Promise<void>;
    listFolder(path: string): Promise<Entry[]>;
    loadSettings(): Promise<Settings>;
    saveSettings(settings: Settings): Promise<void>;
    recoveryWrite(doc: RecoveryDoc): Promise<void>;
    recoveryList(): Promise<RecoveryDoc[]>;
    recoveryRemove(id: string): Promise<void>;
    renderExport(text: string, title: string, options: ExportOptions): Promise<string>;
    exportFile(request: ExportRequest): Promise<void>;
    takeLaunchPaths(): Promise<string[]>;
    onOpenPaths(handler: () => void): Promise<void>;
    window: AppWindow;
}

const tauriWindow: AppWindow = {
    box: () => invoke('window_box'),
    show: () => getCurrentWindow().show(),
    focus: async () => {
        await getCurrentWindow().unminimize();
        await getCurrentWindow().setFocus();
    },
    minimize: () => getCurrentWindow().minimize(),
    toggleMaximize: () => getCurrentWindow().toggleMaximize(),
    isMaximized: () => getCurrentWindow().isMaximized(),
    close: () => getCurrentWindow().close(),
    destroy: () => getCurrentWindow().destroy(),
    onCloseRequest: async (handler) => {
        await getCurrentWindow().onCloseRequested((event) => {
            event.preventDefault();
            handler();
        });
    },
};

export const tauriBackend: Backend = {
    pickFile: () => invoke('pick_file'),
    pickFolder: () => invoke('pick_folder'),
    pickSavePath: (suggested, folder, kind) =>
        invoke('pick_save_path', { suggested, folder, kind }),
    readFile: (path) => invoke('read_file', { path }),
    fileVersion: (path) => invoke('file_version', { path }),
    saveFile: (request) => invoke('save_file', request),
    openLink: (url) => invoke('open_link', { url }),
    reveal: (path) => invoke('reveal', { path }),
    listFolder: (path) => invoke('list_folder', { path }),
    loadSettings: () => invoke('load_settings'),
    saveSettings: (settings) => invoke('save_settings', { settings }),
    recoveryWrite: (doc) => invoke('recovery_write', { doc }),
    recoveryList: () => invoke('recovery_list'),
    recoveryRemove: (id) => invoke('recovery_remove', { id }),
    renderExport: (text, title, options) => invoke('render_export', { text, title, options }),
    exportFile: (request) => invoke('export_file', request),
    takeLaunchPaths: () => invoke('take_launch_paths'),
    onOpenPaths: async (handler) => {
        await listen('open-paths', () => handler());
    },
    window: tauriWindow,
};
