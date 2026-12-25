<template>
    <div class="choice" role="radiogroup" :aria-labelledby="id">
        <span :id="id" :hidden="isLabelHidden">{{ label }}</span>
        <div class="segments">
            <label
                v-for="option in options"
                :key="option.label"
                :class="['segment', { 'is-chosen': option.value === chosen }]"
            >
                <input v-model="chosen" type="radio" :name="id" :value="option.value" />
                {{ option.label }}
            </label>
        </div>
    </div>
</template>

<script setup lang="ts" generic="T extends string | boolean">
const {
    label,
    options,
    isLabelHidden = false,
} = defineProps<{
    label: string;
    options: readonly { value: T; label: string }[];
    isLabelHidden?: boolean;
}>();

const chosen = defineModel<T>({ required: true });

const id = useId();
</script>

<style scoped src="~/assets/css/segments.css" />
