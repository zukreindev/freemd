<template>
    <div ref="root" class="file-menu" @focusout="handleFocusOut" @keydown="handleKeydown">
        <button
            type="button"
            class="opener"
            aria-haspopup="menu"
            :title="name"
            :aria-expanded="isOpen"
            @click="handleClick"
        >
            <span class="name">{{ name }}</span>
            <ChevronIcon />
        </button>
        <div v-if="isOpen" ref="menu" class="menu" role="menu" aria-label="Dosya" tabindex="-1">
            <button
                v-for="{ command, label, keys } in FILE_COMMANDS"
                :key="command"
                type="button"
                role="menuitem"
                tabindex="-1"
                @click="handlePick(command)"
            >
                <span>{{ label }}</span>
                <span class="keys">{{ keys }}</span>
            </button>
        </div>
    </div>
</template>

<script setup lang="ts">
import type { FileCommand } from '~/utils/commands';

const { name } = defineProps<{ name: string }>();

const emit = defineEmits<{ pick: [command: FileCommand] }>();

const root = useTemplateRef('root');
const menu = useTemplateRef('menu');

const isOpen = ref(false);

let focusedBefore: HTMLElement;

const open = async (target: 'menu' | 'firstItem') => {
    focusedBefore = document.activeElement as HTMLElement;
    isOpen.value = true;
    await nextTick();

    if (target === 'menu') menu.value!.focus();
    else (menu.value!.firstElementChild as HTMLElement).focus();
};

const close = () => {
    isOpen.value = false;

    if (menu.value?.contains(document.activeElement)) focusedBefore.focus();
};

// a click made with the keyboard has no count
const handleClick = ({ detail }: MouseEvent) => {
    if (isOpen.value) close();
    else open(detail ? 'menu' : 'firstItem');
};

const handleFocusOut = ({ currentTarget, relatedTarget }: FocusEvent) => {
    if (!(currentTarget as Node).contains(relatedTarget as Node | null)) close();
};

const handlePick = (command: FileCommand) => {
    close();
    emit('pick', command);
};

const handleKeydown = (event: KeyboardEvent) => {
    if (!isOpen.value) return;

    if (event.key === 'Escape') {
        event.preventDefault();
        close();
        return;
    }

    const items = [...menu.value!.children] as HTMLElement[];
    const index = items.indexOf(document.activeElement as HTMLElement);
    const targets: Record<string, HTMLElement> = {
        ArrowDown: items[(index + 1) % items.length]!,
        ArrowUp: items.at(index <= 0 ? -1 : index - 1)!,
        Home: items[0]!,
        End: items.at(-1)!,
    };
    const target = targets[event.key];

    if (!target) return;

    event.preventDefault();
    target.focus();
};

// pressing a drag region moves the window, not the focus
useWindowEvent('pointerdown', ({ target }) => {
    if (isOpen.value && !root.value!.contains(target as Node)) close();
});
</script>

<style scoped>
.file-menu {
    position: relative;
    min-width: 0;
}

.opener {
    display: flex;
    align-items: center;
    gap: 6px;
    max-width: 100%;
    height: 36px;
    padding: 0 10px;
    border-radius: 8px;

    &:hover {
        background: var(--wash);
    }
}

.name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.menu {
    position: absolute;
    z-index: 3;
    top: 42px;
    left: 50%;
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    width: 268px;
    padding: 6px;
    border: 1px solid var(--line);
    border-radius: 14px;
    background: var(--bg);
    box-shadow: var(--menu-shadow);
    color: var(--ink);
    outline: 0;
    translate: -50%;

    & button {
        display: flex;
        align-items: center;
        justify-content: space-between;
        height: 40px;
        padding: 0 12px;
        border-radius: 9px;

        &:hover {
            background: var(--wash);
        }
    }
}

.keys {
    color: var(--mute);
}
</style>
