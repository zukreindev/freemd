const CLOSE_ERROR = 'Pencere kapatılamadı. Yeniden dene.';
const WAITING = 'Dışa aktarma bitince pencere kapanacak.';

export const useClosing = () => {
    const backend = useBackend();
    const documents = useDocuments();
    const { settings, saveSettings } = useSettings();
    const { wake } = useQuiet();
    const { running } = useExporting();
    const isAsking = ref(false);

    const unsaved = computed(() => documents.docs.filter(isDirty));

    // a new request or a cancel ends what is still waiting for an older one
    let version = 0;

    const waitForExport = async () => {
        if (!running.value) return true;

        documents.notice = { tone: 'info', text: WAITING, actions: [] };

        return running.value;
    };

    const closeWindow = async (current: number) => {
        if (!(await waitForExport())) return;

        // old settings are better than a window that cannot be closed
        await saveSettings().catch(() => null);

        if (current !== version) return;
        // written while it was waiting
        if (unsaved.value.length) return requestClose();

        try {
            await backend.window.destroy();
        } catch {
            documents.notice = { tone: 'error', text: CLOSE_ERROR, actions: [] };
        }
    };

    const requestClose = async (): Promise<void> => {
        const current = ++version;

        if (!unsaved.value.length) return closeWindow(current);

        wake();
        isAsking.value = true;
        await backend.window.focus();
    };

    const cancelClose = () => {
        version++;
        isAsking.value = false;

        if (documents.notice?.text === WAITING) documents.notice = null;
    };

    const saveAndClose = async () => {
        const current = version;

        isAsking.value = false;

        if (await documents.saveAll()) await closeWindow(current);
    };

    const discardAndClose = async () => {
        const current = version;
        const texts = unsaved.value.map(({ text }) => text);

        isAsking.value = false;

        // a failed export needs the text for another try
        if (!(await waitForExport()) || current !== version) return;
        // the answer did not cover what was typed after it
        if (unsaved.value.some(({ text }) => !texts.includes(text))) return requestClose();

        const { lastFile } = settings.value;

        await documents.discardAll();
        // only its changes are gone, it opens again at the next start
        settings.value.lastFile = lastFile;
        await closeWindow(current);
    };

    return { isAsking, unsaved, requestClose, cancelClose, saveAndClose, discardAndClose };
};
