export type FileCommand = 'create' | 'openFile' | 'openFolder' | 'save' | 'saveAs' | 'export';
export type Command = FileCommand | 'toggleSidebar';

export const FILE_COMMANDS: { command: FileCommand; label: string; keys: string }[] = [
    { command: 'create', label: 'Yeni', keys: 'Ctrl N' },
    { command: 'openFile', label: 'Dosya aç', keys: 'Ctrl O' },
    { command: 'openFolder', label: 'Klasör aç', keys: 'Ctrl Shift O' },
    { command: 'save', label: 'Kaydet', keys: 'Ctrl S' },
    { command: 'saveAs', label: 'Farklı kaydet', keys: 'Ctrl Shift S' },
    { command: 'export', label: 'Dışa aktar', keys: 'Ctrl E' },
];

// turkish keyboards have another letter in that place and the backslash on the asterisk key
const isBackslash = ({ key, code }: KeyboardEvent) =>
    key === '\\' || code === 'Backslash' || (key === '*' && code === 'Minus');

export const findCommand = (event: KeyboardEvent): Command | undefined => {
    const { key, ctrlKey, shiftKey, altKey, metaKey } = event;

    if (!ctrlKey || altKey || metaKey || event.getModifierState('AltGraph')) return;
    if (isBackslash(event)) return shiftKey ? undefined : 'toggleSidebar';

    const pressed = `Ctrl ${shiftKey ? 'Shift ' : ''}${key.toUpperCase()}`;

    return FILE_COMMANDS.find(({ keys }) => keys === pressed)?.command;
};
