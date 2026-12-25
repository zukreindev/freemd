<template>
    <dialog
        ref="dialog"
        aria-labelledby="close-question"
        @close="open = false"
        @keydown.tab="handleTab"
    >
        <h2 id="close-question">Değişiklikler kaydedilsin mi?</h2>
        <ul>
            <li v-for="{ id, name } in docs" :key="id" :title="name">{{ name }}</li>
        </ul>
        <div class="answers">
            <button type="button" class="main-answer" autofocus @click="emit('save')">
                Kaydet
            </button>
            <button type="button" @click="emit('discard')">Kaydetme</button>
            <button type="button" @click="open = false">Vazgeç</button>
        </div>
    </dialog>
</template>

<script setup lang="ts">
import type { Doc } from '~/utils/documents';

const { docs } = defineProps<{ docs: Doc[] }>();

const open = defineModel<boolean>('open', { required: true });

const emit = defineEmits<{ save: []; discard: [] }>();

const dialog = useTemplateRef('dialog');

// the browser would move on to its own toolbars, which this window does not have
const handleTab = (event: KeyboardEvent) => {
    const buttons = [...dialog.value!.querySelectorAll('button')];

    if (event.shiftKey) buttons.reverse();
    if (document.activeElement !== buttons.at(-1)) return;

    event.preventDefault();
    buttons[0]!.focus();
};

watch(open, (isOpen) => (isOpen ? dialog.value!.showModal() : dialog.value!.close()));
</script>

<style scoped>
dialog {
    box-sizing: border-box;
    width: 360px;
    max-width: calc(100% - 32px);
    padding: 24px;
    border: 1px solid var(--line);
    border-radius: 14px;
    background: var(--bg);
    box-shadow: var(--menu-shadow);
    color: var(--ink);

    &::backdrop {
        background: color-mix(in oklab, var(--bg) 60%, transparent);
    }
}

h2 {
    margin: 0;
    font-size: 17px;
    font-weight: 700;
    line-height: 1.3;
}

ul {
    max-height: 168px;
    margin: 12px 0 20px;
    padding: 0;
    overflow-y: auto;
    color: var(--mute);
    list-style: none;
    scrollbar-width: thin;
    scrollbar-color: var(--line) transparent;
}

li {
    padding: 3px 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* the last answer has no edge, so its text ends where the dialog does */
.answers {
    display: flex;
    gap: 4px;
    margin-right: -16px;

    & button {
        height: 44px;
        padding: 0 16px;
        border-radius: 11px;

        &:hover {
            background: var(--wash);
        }

        &:focus-visible {
            outline-offset: 2px;
        }
    }

    & .main-answer,
    & .main-answer:hover {
        margin-right: auto;
        padding: 0 24px;
        background: var(--accent);
        color: var(--on-accent);
        font-weight: 650;
    }
}
</style>
