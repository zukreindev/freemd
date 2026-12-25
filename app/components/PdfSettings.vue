<template>
    <ChoiceGroup
        label="Kâğıt"
        :model-value="options.paper"
        :options="PAPERS"
        @update:model-value="(paper) => change({ paper })"
    />
    <ChoiceGroup
        label="Yön"
        :model-value="options.landscape"
        :options="ORIENTATIONS"
        @update:model-value="(landscape) => change({ landscape })"
    />
    <FontSizeStepper
        :model-value="options.fontPt"
        :min="8"
        :max="16"
        unit="pt"
        @update:model-value="(fontPt) => change({ fontPt })"
    />
    <div class="numbers">
        <label>
            Sayfa numarası
            <input
                type="checkbox"
                role="switch"
                :checked="options.pageNumbers"
                @change="change({ pageNumbers: !options.pageNumbers })"
            />
        </label>
        <p v-if="options.pageNumbers && options.margins.bottom < NUMBER_ROOM_MM">
            Sayfa numarası için alt boşluk en az {{ NUMBER_ROOM_MM }} mm olmalı.
        </p>
    </div>
</template>

<script setup lang="ts">
import type { PdfOptions } from '~/utils/backend';

const PAPERS = [
    { value: 'a4', label: 'A4' },
    { value: 'a5', label: 'A5' },
    { value: 'letter', label: 'Letter' },
] as const;
const ORIENTATIONS = [
    { value: false, label: 'Dikey' },
    { value: true, label: 'Yatay' },
];
const NUMBER_ROOM_MM = 4;

const options = defineModel<PdfOptions>({ required: true });

const change = (changes: Partial<PdfOptions>) => {
    options.value = { ...options.value, ...changes };
};
</script>

<style scoped>
.numbers {
    margin-top: -12px;
}

label {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 44px;
    cursor: pointer;
}

input {
    appearance: none;
    width: 40px;
    height: 24px;
    margin: 0;
    padding: 3px;
    border-radius: 12px;
    background: var(--mute);
    cursor: pointer;

    &::before {
        content: '';
        display: block;
        width: 18px;
        height: 18px;
        border-radius: 50%;
        background: var(--bg);
    }

    &:checked {
        background: var(--accent);

        &::before {
            margin-left: auto;
        }
    }

    &:focus-visible {
        outline: 2px solid var(--accent);
        outline-offset: 2px;
    }
}

p {
    margin: 0;
    color: var(--mute);
    font-size: 13px;
}
</style>
