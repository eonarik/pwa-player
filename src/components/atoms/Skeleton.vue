<!-- src/components/atoms/Skeleton.vue -->

<script setup lang="ts">
withDefaults(
  defineProps<{
    /** Высота блока (утилитарные классы Tailwind, например h-4) */
    height?: string;
    /** Ширина блока (утилитарные классы Tailwind, например w-24 или w-full) */
    width?: string;
    /** Форма: строка текста, круг (аватар) или прямоугольник (обложка) */
    shape?: 'line' | 'circle' | 'rect';
  }>(),
  { height: 'h-4', width: 'w-full', shape: 'line' },
);
</script>

<template>
  <div
    class="animate-pulse bg-card-bg"
    :class="[
      width,
      height,
      shape === 'circle' ? 'rounded-full' : shape === 'rect' ? 'rounded-card' : 'rounded',
    ]"
    data-testid="skeleton"
  />
</template>