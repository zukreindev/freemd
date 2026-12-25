<template>
    <div class="font-size" role="group" :aria-labelledby="id">
        <span :id="id">Yazı boyutu</span>
        <div class="steps">
            <button type="button" aria-label="Yazıyı küçült" @click="step(-1)">−</button>
            <span class="size">{{ size }} {{ unit }}</span>
            <button type="button" aria-label="Yazıyı büyüt" @click="step(1)">+</button>
        </div>
    </div>
</template>

<script setup lang="ts">
const { min, max, unit } = defineProps<{ min: number; max: number; unit: string }>();

const size = defineModel<number>({ required: true });

const id = useId();

const step = (change: number) => {
    size.value = Math.min(Math.max(size.value + change, min), max);
};
</script>

<style scoped>
.font-size {
    display: flex;
    align-items: center;
    justify-content: space-between;
}

.steps {
    display: flex;
    align-items: center;
}

.size {
    min-width: 48px;
    font-variant-numeric: tabular-nums;
    text-align: center;
}

button {
    width: 44px;
    height: 44px;
    border-radius: 8px;
    font-size: 18px;

    &:hover {
        background: var(--line);
    }
}
</style>
