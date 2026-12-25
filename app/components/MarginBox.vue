<template>
    <label class="margin-box">
        {{ label }}
        <input
            v-model="draft"
            type="number"
            min="0"
            :max="max"
            @change="apply(+draft)"
            @keydown.up.prevent="handleArrow($event, 1)"
            @keydown.down.prevent="handleArrow($event, -1)"
        />
        {{ unit }}
    </label>
</template>

<script setup lang="ts">
const LARGE_STEP = 10;

const { label, max, unit } = defineProps<{ label: string; max: number; unit: string }>();

const margin = defineModel<number>({ required: true });

// what is typed counts from Enter or leaving the box on, empty is 0
const draft = ref<number | ''>(margin.value);

const apply = async (size: number) => {
    margin.value = size;
    await nextTick();
    // the margin may be at its limit already, then nothing else replaces what was typed
    draft.value = margin.value;
};

const handleArrow = ({ shiftKey }: KeyboardEvent, direction: number) =>
    apply(+draft.value + direction * (shiftKey ? LARGE_STEP : 1));

watch(margin, (size) => {
    draft.value = size;
});
</script>

<style scoped>
.margin-box {
    display: grid;
    place-content: center;
    place-items: center;
    gap: 2px;
    color: var(--mute);
    font-size: 13px;
}

input {
    box-sizing: border-box;
    appearance: textfield;
    width: 64px;
    height: 44px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--bg);
    color: var(--ink);
    font: inherit;
    font-size: 16px;
    font-variant-numeric: tabular-nums;
    text-align: center;

    &::-webkit-inner-spin-button {
        display: none;
    }

    &:focus {
        border-color: var(--accent);
    }

    &:focus-visible {
        outline: 2px solid var(--accent);
        outline-offset: -2px;
    }
}
</style>
