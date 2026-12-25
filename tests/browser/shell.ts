import { EditorView } from '@codemirror/view';
import type {} from '@vitest/browser-playwright';
import { expect } from 'vitest';
import { cdp, page } from 'vitest/browser';
import { createApp } from 'vue';
import { clearNuxtState, useNuxtApp, useState } from '#imports';
import type { Backend, Settings } from '~/utils/backend';
import App from '~/app.vue';
import { createDisk, SETTINGS } from '../disk';

export const FOLDER = 'C:\\Notlar';
export const NOTE = `${FOLDER}\\Not.md`;
export const OTHER = `${FOLDER}\\Başka.md`;
export const RECIPE = `${FOLDER}\\Tarifler\\Ekmek.md`;
export const OUTSIDE = 'D:\\Dışarıda.md';

type Start = {
    settings?: Partial<Settings>;
    files?: Record<string, string>;
    prepare?: (disk: ReturnType<typeof createDisk>) => void;
};

let app: ReturnType<typeof createApp> | undefined;

export const closeShell = () => {
    app?.unmount();
    app = undefined;
    document.querySelector('#shell')?.remove();
};

export const openShell = async ({ settings, files = {}, prepare }: Start = {}) => {
    const disk = createDisk();

    disk.backend.loadSettings.mockResolvedValue({ ...structuredClone(SETTINGS), ...settings });
    for (const [path, text] of Object.entries(files)) disk.put(path, text);
    prepare?.(disk);

    const root = document.createElement('div');

    root.id = 'shell';
    document.body.append(root);
    clearNuxtState();
    useState<Backend>('backend', () => disk.backend);
    app = createApp(App);
    useNuxtApp().runWithContext(() => app!.mount(root));
    await expect.poll(() => disk.backend.window.show.mock.calls.length).toBe(1);

    return disk;
};

export const openNote = (text = '# Bir\n\nmetin', start: Start = {}) =>
    openShell({
        ...start,
        settings: { lastFile: NOTE, lastFolder: FOLDER, sidebarOpen: true, ...start.settings },
        files: { [NOTE]: text, [OTHER]: 'başka', [RECIPE]: '# Ekmek', ...start.files },
    });

export const screenOf = () =>
    (app!._instance as unknown as { setupState: { screen: string } }).setupState.screen;

export const editor = () =>
    EditorView.findFromDOM(document.querySelector<HTMLElement>('.cm-editor')!)!;
export const editorText = () => editor().state.doc.toString();
export const cursor = () => editor().state.selection.main.head;

export const titleBar = () => document.querySelector<HTMLElement>('header')!;
export const statusBar = () => document.querySelector<HTMLElement>('footer')!;
export const sideBar = () => document.querySelector<HTMLElement>('nav');
export const opacityOf = (element: HTMLElement) => Number(getComputedStyle(element).opacity);

export const button = (name: string | RegExp) => page.getByRole('button', { name, exact: true });
export const fileButton = () => titleBar().querySelector<HTMLElement>('[aria-haspopup="menu"]')!;
export const menuItems = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
export const treeItems = () => [...document.querySelectorAll<HTMLElement>('[role="treeitem"]')];
export const treeItem = (title: string) => treeItems().find((item) => item.title === title)!;
export const openDocRows = () => [...document.querySelectorAll<HTMLElement>('nav ul button')];
export const openDocs = () => openDocRows().map(({ title }) => title);
export const dirtyDots = (parent: HTMLElement) =>
    parent.querySelectorAll('[role="img"][aria-label="Kaydedilmedi"]').length;
export const dialog = () => document.querySelector('dialog')!;
export const notice = () => document.querySelector<HTMLElement>('[role="status"], [role="alert"]');

export const emulate = (features: { name: string; value: string }[]) =>
    cdp().send('Emulation.setEmulatedMedia', { features });
