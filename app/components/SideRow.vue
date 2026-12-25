<template>
    <button
        type="button"
        class="side-row"
        :title="title ?? label"
        :aria-current="isCurrent"
        :style="{ '--row-level': level }"
    >
        <span class="label">{{ label }}</span>
        <slot />
    </button>
</template>

<script setup lang="ts">
const {
    label,
    title,
    level = 1,
    isCurrent = false,
} = defineProps<{ label: string; title?: string; level?: number; isCurrent?: boolean }>();
</script>

<style scoped>
.side-row {
    display: flex;
    flex: none;
    align-items: center;
    gap: 8px;
    box-sizing: border-box;
    width: 100%;
    min-height: 40px;
    padding: 8px 12px 8px calc(12px + (var(--row-level) - 1) * 14px);
    border-radius: 8px;
    color: var(--mute);
    font-weight: 450;
    text-align: left;

    &:hover {
        background: var(--line);
    }

    &[aria-current='true'] {
        color: var(--ink);
        font-weight: 650;
    }
}

.label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
</style>
