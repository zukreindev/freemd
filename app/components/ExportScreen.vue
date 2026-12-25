<template>
    <div ref="root" class="export-screen">
        <header data-tauri-drag-region>
            <button type="button" aria-label="Editöre dön" @click="emit('close')">
                <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
                    <path d="M15 9H3.5M8 4.5L3.5 9 8 13.5" />
                </svg>
            </button>
            <div class="name" data-tauri-drag-region>{{ doc.name }}</div>
            <WindowButtons class="window-buttons" />
        </header>
        <NoticeBar v-if="documents.notice" :notice="documents.notice" />
        <div class="content">
            <main>
                <MarginPreview
                    v-model:margins="margins"
                    :html="html"
                    :page="page"
                    :unit="format === 'pdf' ? 'mm' : 'px'"
                    :has-number="format === 'pdf' && pdf.pageNumbers"
                />
            </main>
            <ExportSettings :is-exporting="isExporting" @save="exportDocument(doc, heading)" />
        </div>
    </div>
</template>

<script setup lang="ts">
import type { Doc } from '~/utils/documents';

const { doc, heading = '' } = defineProps<{ doc: Doc; heading?: string }>();

const emit = defineEmits<{ close: [] }>();

const documents = useDocuments();
const { format, pdf, page, margins } = useExportOptions();
const { isExporting, exportDocument } = useExporting();
const html = useFirstPage(() => doc);

const root = useTemplateRef('root');

// in a narrow window the settings are below the preview, which has to stay in view
onMounted(() =>
    root.value!.querySelector<HTMLElement>('input:checked')!.focus({ preventScroll: true }),
);
</script>

<style scoped>
.export-screen {
    position: fixed;
    z-index: 4;
    inset: 0;
    display: flex;
    flex-direction: column;
    background: var(--bg);
    font: var(--shell-font);
    user-select: none;
}

header {
    display: flex;
    flex: none;
    align-items: center;
    height: var(--titlebar-height);
    background: var(--wash);

    & > button {
        display: grid;
        flex: none;
        place-items: center;
        width: 44px;
        height: 100%;
        margin-left: 6px;
        border-radius: 8px;

        &:hover {
            background: var(--line);
        }
    }
}

svg {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.5;
    stroke-linecap: round;
    stroke-linejoin: round;
}

/* the padding is what the window buttons take more than the button on the left */
.name {
    flex: 1;
    min-width: 0;
    padding-left: 88px;
    overflow: hidden;
    color: var(--mute);
    text-align: center;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* the bar has the color that they show under the pointer elsewhere */
.window-buttons {
    --wash: var(--line);
}

.content {
    display: flex;
    flex: 1;
    min-height: 0;
}

main {
    flex: 1;
    min-width: 0;
    background: var(--wash);
}

aside {
    flex: none;
    width: 312px;
}

.content,
aside {
    overflow-y: auto;
    scrollbar-width: thin;
    scrollbar-color: var(--line) transparent;
}

@media (max-width: 720px) {
    .content {
        flex-direction: column;
    }

    main {
        flex: none;
    }

    aside {
        width: auto;
        overflow: visible;
    }
}
</style>
