<template>
    <div class="notice-bar" :role="notice.tone === 'error' ? 'alert' : 'status'">
        <p>{{ notice.text }}</p>
        <button v-for="{ label, run } in notice.actions" :key="label" type="button" @click="run">
            {{ label }}
        </button>
    </div>
</template>

<script setup lang="ts">
import type { Notice } from '~/utils/documents';

const { notice } = defineProps<{ notice: Notice }>();
</script>

<style scoped>
.notice-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    padding: 0 12px;
    background: var(--wash);
}

p {
    margin: 0;
    padding: 11px 12px;
    overflow-wrap: anywhere;
    user-select: text;
}

button {
    height: 44px;
    padding: 0 12px;
    color: var(--accent);
    font-weight: 650;

    &:hover {
        background: var(--line);
    }
}
</style>
