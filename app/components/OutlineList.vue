<template>
    <ul v-if="headings.length" class="side-list">
        <li v-for="({ text, level, pos }, index) in headings" :key="pos">
            <SideRow
                :label="text"
                :level="level"
                :is-current="index === active"
                @click="emit('go', pos)"
            />
        </li>
    </ul>
    <p v-else class="side-empty">Bu belgede başlık yok</p>
</template>

<script setup lang="ts">
import type { Heading } from '~/editor/stats';

const { headings, active } = defineProps<{ headings: Heading[]; active: number | null }>();

const emit = defineEmits<{ go: [pos: number] }>();
</script>
