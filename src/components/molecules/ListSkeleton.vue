<!-- src/components/molecules/ListSkeleton.vue -->

<script setup lang="ts">
import Skeleton from '../atoms/Skeleton.vue';

withDefaults(
  defineProps<{
    /** Количество строк-заглушек */
    rows?: number;
    /** Показывать кружок (обложка) слева в каждой строке */
    withCover?: boolean;
  }>(),
  { rows: 6, withCover: true },
);
</script>

<template>
  <div class="flex w-full flex-col gap-0.5 py-2" data-testid="list-skeleton">
    <div v-for="i in rows" :key="i" class="flex items-center gap-3 px-2 py-2">
      <Skeleton v-if="withCover" shape="rect" height="h-10" width="w-10" />
      <div class="min-w-0 flex-1 space-y-1.5">
        <Skeleton height="h-4" :width="i % 3 === 0 ? 'w-1/2' : 'w-2/3'" />
        <Skeleton height="h-3" width="w-1/3" />
      </div>
    </div>
  </div>
</template>