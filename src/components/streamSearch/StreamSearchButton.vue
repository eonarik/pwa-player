<!-- src/components/streamSearch/StreamSearchButton.vue -->
<!--
  Кнопка «Найти в стримингах» для шапки списка треков.
  Скрыта, если нет ни одного стримингового плагина.
-->

<script setup lang="ts">
import { useStreamSearch } from '@/composables/useStreamSearch';
import IconButton from '@/components/atoms/IconButton.vue';
import type { Track } from '@/types/track';

const props = defineProps<{
  tracks: Track[];
}>();

const { hasStreamingPlugins, openStreamSearch } = useStreamSearch();

function onClick(): void {
  openStreamSearch(props.tracks);
}
</script>

<template>
  <IconButton
    v-if="hasStreamingPlugins"
    icon="search"
    label="Найти в стримингах"
    data-testid="stream-search-open"
    @click="onClick"
  />
</template>
