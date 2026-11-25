<!-- src/plugins/shared/FolderMovePicker.vue -->

<script setup lang="ts">
import { ref, computed } from 'vue';
import ModalLayout from '@/components/molecules/ModalLayout.vue';
import Button from '@/components/atoms/Button.vue';
import { modalService } from '@/services/ui/ModalService';
import type { FolderRef } from '@/types/folder';
import type { FolderId } from '@/types/ids';
import { buildMovePickerModel } from './movePicker.model';
import MovePickerNode from './MovePickerNode.vue';

const props = defineProps<{
  /** Полный список папок плагина (все корни и поддеревья, без вырезания). */
  folders: FolderRef[];
  /** id перемещаемой папки; для файлов — null. */
  excludeId?: FolderId | null;
  /** Родитель перемещаемой сущности (muted «уже здесь»). */
  currentParentId?: FolderId | null;
}>();

const selectedId = ref<FolderId | null>(null);
/** Раскрытые узлы. По умолчанию всё свёрнуто — виден только корень. */
const expanded = ref<Set<FolderId>>(new Set());

const model = computed(() =>
  buildMovePickerModel(props.folders, props.excludeId ?? null, props.currentParentId ?? null),
);

function toggle(id: FolderId): void {
  const next = new Set(expanded.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  expanded.value = next;
}

function select(id: FolderId): void {
  // Запрещённые узлы не выбираются (защита на случай программного вызова).
  if (model.value.disabledReason.has(id)) return;
  selectedId.value = id;
}

function confirm(): void {
  const folder = props.folders.find((f) => f.id === selectedId.value) ?? null;
  modalService.confirm(folder);
}

function cancel(): void {
  modalService.cancel();
}
</script>

<template>
  <ModalLayout title="Выберите папку" max-width="sm" @close="cancel">
    <div class="max-h-64 overflow-y-auto" data-testid="move-picker-tree">
      <MovePickerNode
        v-for="root in model.roots"
        :key="root.folder.id"
        :node="root"
        :depth="0"
        :expanded="expanded"
        :disabled-reason="model.disabledReason"
        :selected-id="selectedId"
        @toggle="toggle"
        @select="select"
      />
    </div>

    <template #footer>
      <div class="flex items-center justify-end gap-2">
        <Button variant="ghost" @click="cancel">Отмена</Button>
        <Button variant="primary" :disabled="selectedId === null" data-testid="move-picker-confirm" @click="confirm">
          Переместить
        </Button>
      </div>
    </template>
  </ModalLayout>
</template>
