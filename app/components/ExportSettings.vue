<template>
    <aside class="export-settings" aria-label="Dışa aktarma ayarları">
        <h1>Dışa aktar</h1>
        <ChoiceGroup v-model="format" label="Biçim" :options="FORMATS" is-label-hidden />
        <MarginPresets v-model="margins" :format="format" />
        <PdfSettings v-if="format === 'pdf'" v-model="pdf" />
        <HtmlSettings v-else v-model="html" />
        <button type="button" class="save" :disabled="isExporting" @click="emit('save')">
            {{ isExporting ? 'Hazırlanıyor' : `${format.toUpperCase()} olarak kaydet` }}
        </button>
    </aside>
</template>

<script setup lang="ts">
const FORMATS = [
    { value: 'pdf', label: 'PDF' },
    { value: 'html', label: 'HTML' },
] as const;

const { isExporting } = defineProps<{ isExporting: boolean }>();

const emit = defineEmits<{ save: [] }>();

const { format, pdf, html, margins } = useExportOptions();
</script>

<style scoped>
.export-settings {
    display: flex;
    flex-direction: column;
    gap: 22px;
    box-sizing: border-box;
    padding: 28px 24px 24px;
}

h1 {
    margin: 0;
    font-size: 26px;
    font-weight: 750;
    line-height: 1.15;
    letter-spacing: -0.02em;
}

.save {
    flex: none;
    height: 48px;
    margin-top: auto;
    border-radius: 11px;
    background: var(--accent);
    color: var(--on-accent);
    font-size: 15px;
    font-weight: 650;

    &:focus-visible {
        outline-offset: 2px;
    }

    &:disabled {
        opacity: 0.6;
        cursor: default;
    }
}
</style>
