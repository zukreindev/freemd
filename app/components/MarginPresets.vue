<template>
    <div class="choice" role="group" :aria-labelledby="id">
        <span :id="id">Boşluklar</span>
        <div class="segments">
            <button
                v-for="{ label, size } in MARGIN_PRESETS[format]"
                :key="label"
                type="button"
                :class="['segment', { 'is-chosen': isEven(size) }]"
                :aria-pressed="isEven(size)"
                @click="margins = evenMargins(size)"
            >
                {{ label }}
            </button>
        </div>
    </div>
</template>

<script setup lang="ts">
import type { Margins } from '~/utils/backend';
import type { ExportFormat } from '~/utils/export';

const { format } = defineProps<{ format: ExportFormat }>();

const margins = defineModel<Margins>({ required: true });

const id = useId();

const isEven = (size: number) => Object.values(margins.value).every((margin) => margin === size);
</script>

<style scoped src="~/assets/css/segments.css" />
