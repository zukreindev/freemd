import type { Doc } from '~/utils/documents';

const CHANGE_DELAY_MS = 150;

export const useFirstPage = (doc: () => Doc) => {
    const backend = useBackend();
    const { format, options } = useExportOptions();
    const html = ref('');

    const text = computed(() => firstPageText(doc().text));
    // the place of the frame makes the margins, so they never need another page
    const look = computed(() => ({ ...options.value, margins: evenMargins(0) }));

    let version = 0;
    let timer: number | undefined;

    const render = async () => {
        const current = ++version;
        const title = withoutExtension(doc().name);
        const page = await backend.renderExport(text.value, title, look.value);

        if (current === version) html.value = page;
    };

    watch(
        [format, text, () => JSON.stringify(look.value)],
        ([newFormat], [oldFormat]) => {
            window.clearTimeout(timer);
            // the old page stays when it cannot be made
            timer = window.setTimeout(
                () => render().catch(() => null),
                newFormat === oldFormat ? CHANGE_DELAY_MS : 0,
            );
        },
        { immediate: true },
    );

    onBeforeUnmount(() => window.clearTimeout(timer));

    return html;
};
