<!-- src/plugins/shared/FolderMovePicker.vue -->

<script setup lang="ts">
import type { FolderRef } from '@/types/folder';
import type { FolderId } from '@/types/ids';
import FolderTreePicker from './FolderTreePicker.vue';

defineProps<{
  /** Полный список папок плагина (все корни и поддеревья, без вырезания). */
  folders: FolderRef[];
  /** id перемещаемой папки; для файлов — null. */
  excludeId?: FolderId | null;
  /** Родитель перемещаемой сущности (muted «уже здесь»). */
  currentParentId?: FolderId | null;
}>();
</script>

<template>
  <FolderTreePicker
    :folders="folders"
    :exclude-id="excludeId"
    :current-parent-id="currentParentId"
    confirm-label="Переместить"
  />
</template>

