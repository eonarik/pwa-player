<!-- src/components/streamSearch/StreamSearchOptions.vue -->
<!--
  Действия применения совпадений: метаданные и источник воспроизведения.
  Скачивание вынесено в DownloadModal (через PlaylistHeader / FolderActions).
-->

<script setup lang="ts">
import Checkbox from '@/components/atoms/Checkbox.vue';

const applyMetadata = defineModel<boolean>('applyMetadata', { default: true });
const useAsSource = defineModel<boolean>('useAsSource', { default: true });
</script>

<template>
  <div class="flex flex-col gap-2">
    <Checkbox
      v-model="applyMetadata"
      label="Применить метаданные"
      data-testid="stream-search-apply-metadata"
    />
    <Checkbox
      v-model="useAsSource"
      label="Использовать выбранный сервис как один из источников воспроизведения"
      data-testid="stream-search-use-source"
    />
  </div>
</template>
