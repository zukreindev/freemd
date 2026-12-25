import type { Settings } from '~/utils/backend';

const createSettings = (): Settings => ({
    theme: 'system',
    lastFolder: null,
    lastFile: null,
    sidebarOpen: false,
    sidebarTab: 'files',
    window: null,
    exportPdf: {
        paper: 'a4',
        landscape: false,
        margins: { top: 20, right: 20, bottom: 20, left: 20 },
        fontPt: 11,
        pageNumbers: true,
    },
    exportHtml: {
        margins: { top: 48, right: 48, bottom: 48, left: 48 },
        textWidth: 'medium',
        fontPx: 17,
    },
});

export const useSettings = () => {
    const backend = useBackend();
    const settings = useState('settings', createSettings);
    const isSystemDark = useMediaQuery('(prefers-color-scheme: dark)');

    const dark = computed(() => {
        const { theme } = settings.value;

        return theme === 'system' ? isSystemDark.value : theme === 'dark';
    });

    const toggleTheme = () => {
        settings.value.theme = dark.value ? 'light' : 'dark';
    };

    const loadSettings = async () => {
        settings.value = await backend.loadSettings();
    };

    const saveSettings = async () => {
        await backend.saveSettings({ ...settings.value, window: await backend.window.box() });
    };

    return { settings, dark, toggleTheme, loadSettings, saveSettings };
};
