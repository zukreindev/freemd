<template>
    <div class="start-hints">
        <div class="column">
            <button
                v-for="{ command, label, keys } in HINTS"
                :key="command"
                type="button"
                @click="emit('pick', command)"
            >
                <span class="label">{{ label }}</span>
                <span>{{ keys }}</span>
            </button>
        </div>
    </div>
</template>

<script setup lang="ts">
import type { FileCommand } from '~/utils/commands';

const HINTS = FILE_COMMANDS.filter(({ command }) => ['openFile', 'openFolder'].includes(command));

const emit = defineEmits<{ pick: [command: FileCommand] }>();
</script>

<style scoped>
/* below the empty title of the editor, with the same place for a scroll bar */
.start-hints {
    --title-height: calc(2.5 * 1.12 * var(--text-size));

    position: absolute;
    inset: calc(44px + var(--title-height) + 40px) 0 auto;
    overflow: hidden;
    scrollbar-gutter: stable;
    scrollbar-width: thin;
    font-size: 15px;
    pointer-events: none;
}

.column {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    box-sizing: border-box;
    max-width: calc(var(--margin-start) + var(--column-width) + var(--margin-end));
    margin-inline: auto;
    padding-inline: calc(var(--margin-start) - 12px) var(--margin-end);
    color: var(--mute);
}

button {
    display: flex;
    align-items: center;
    gap: 24px;
    min-height: 44px;
    padding: 0 12px;
    border-radius: 8px;
    pointer-events: auto;

    &:hover {
        background: var(--wash);
    }
}

.label {
    width: 84px;
    color: var(--ink);
    text-align: left;
}

@media (max-width: 720px) {
    .start-hints {
        --title-height: calc(2 * 1.12 * var(--text-size));
    }
}
</style>
