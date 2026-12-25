<template>
    <footer class="status-bar">
        <span class="words">{{ words.toLocaleString('tr') }} kelime</span>
        <button
            type="button"
            :aria-label="dark ? 'Gündüz görünümüne geç' : 'Gece görünümüne geç'"
            @click="toggleTheme"
        >
            <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
                <circle cx="9" cy="9" r="6.3" />
                <path d="M9 2.7a6.3 6.3 0 0 1 0 12.6z" />
            </svg>
        </button>
    </footer>
</template>

<script setup lang="ts">
const { words } = defineProps<{ words: number }>();

const { dark, toggleTheme } = useSettings();
</script>

<style scoped>
.status-bar {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 4px;
    padding-right: 6px;
    color: var(--mute);
}

.words {
    font-variant-numeric: tabular-nums;
}

button {
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    border-radius: 8px;

    &:hover {
        background: var(--wash);
    }
}

circle {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.4;
}

path {
    fill: currentColor;
}
</style>
