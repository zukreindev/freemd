<template>
    <ChoiceGroup
        label="Metin genişliği"
        :model-value="options.textWidth"
        :options="WIDTHS"
        @update:model-value="(textWidth) => change({ textWidth })"
    />
    <FontSizeStepper
        :model-value="options.fontPx"
        :min="14"
        :max="22"
        unit="px"
        @update:model-value="(fontPx) => change({ fontPx })"
    />
</template>

<script setup lang="ts">
import type { HtmlOptions } from '~/utils/backend';

const WIDTHS = [
    { value: 'narrow', label: 'Dar' },
    { value: 'medium', label: 'Orta' },
    { value: 'full', label: 'Tam' },
] as const;

const options = defineModel<HtmlOptions>({ required: true });

const change = (changes: Partial<HtmlOptions>) => {
    options.value = { ...options.value, ...changes };
};
</script>
