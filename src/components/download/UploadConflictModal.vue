<!-- src/components/download/UploadConflictModal.vue -->

<script setup lang="ts">
import { ref } from 'vue';
import ModalLayout from '@/components/molecules/ModalLayout.vue';
import Button from '@/components/atoms/Button.vue';
import Checkbox from '@/components/atoms/Checkbox.vue';
import { modalService } from '@/services/ui/ModalService';
import type { UploadConflictChoice, UploadConflictResult } from '@/services/download/uploadConflict';

const props = defineProps<{
  fileName: string;
  folderName: string;
}>();

const applyToAll = ref(false);

function choose(choice: UploadConflictChoice): void {
  const result: UploadConflictResult = { choice, applyToAll: applyToAll.value };
  modalService.confirm(result);
}

function cancel(): void {
  modalService.confirm({ choice: 'cancel', applyToAll: false } satisfies UploadConflictResult);
}
</script>

<template>
  <ModalLayout title="Файл уже существует" max-width="sm" @close="cancel">
    <div class="flex flex-col gap-3 text-sm text-fg">
      <p>
        В папке «{{ props.folderName }}» уже есть файл
        <span class="font-medium break-all">{{ props.fileName }}</span
        >.
      </p>
      <p class="text-xs text-fg-muted">Перезаписать его, сохранить под новым именем или отменить?</p>
      <Checkbox v-model="applyToAll" label="Применить ко всем в этом пакете" />
    </div>

    <template #footer>
      <div class="flex flex-wrap items-center justify-end gap-2">
        <Button variant="ghost" data-testid="upload-conflict-cancel" @click="cancel">Отмена</Button>
        <Button variant="secondary" data-testid="upload-conflict-rename" @click="choose('rename')">
          Переименовать
        </Button>
        <Button variant="primary" data-testid="upload-conflict-overwrite" @click="choose('overwrite')">
          Перезаписать
        </Button>
      </div>
    </template>
  </ModalLayout>
</template>
