<!-- src/plugins/shared/UploadFilesModal.vue -->

<script setup lang="ts">
import { computed, ref } from 'vue';
import ModalLayout from '@/components/molecules/ModalLayout.vue';
import Button from '@/components/atoms/Button.vue';
import Icon from '@/components/atoms/Icon.vue';
import { modalService } from '@/services/ui/ModalService';

const props = withDefaults(
  defineProps<{
    folderName?: string;
    submitLabel?: string;
  }>(),
  {
    folderName: '',
    submitLabel: 'Загрузить',
  },
);

const files = ref<File[]>([]);
const fileInputRef = ref<HTMLInputElement | null>(null);

const totalSize = computed(() => files.value.reduce((sum, f) => sum + f.size, 0));
const canSubmit = computed(() => files.value.length > 0);

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} КБ`;
  return `${Math.round((bytes / (1024 * 1024)) * 10) / 10} МБ`;
}

function pick(): void {
  fileInputRef.value?.click();
}

function onFileChange(event: Event): void {
  const input = event.target as HTMLInputElement;
  const picked = Array.from(input.files ?? []);
  // Сброс value: повторный выбор того же файла тоже должен сработать.
  input.value = '';
  if (picked.length === 0) return;

  const known = new Set(files.value.map((f) => `${f.name}:${f.size}`));
  const fresh = picked.filter((f) => !known.has(`${f.name}:${f.size}`));
  files.value = [...files.value, ...fresh];
}

function removeAt(index: number): void {
  files.value = files.value.filter((_, i) => i !== index);
}

function submit(): void {
  if (!canSubmit.value) return;
  modalService.confirm(files.value);
}

function cancel(): void {
  modalService.cancel();
}
</script>

<template>
  <ModalLayout title="Загрузить файлы" max-width="md" disable-backdrop-close @close="cancel">
    <div class="flex flex-col gap-4">
      <p class="text-xs text-fg-muted">
        <template v-if="props.folderName">В папку «{{ props.folderName }}». </template>
        Файлы загружаются по одному, имя конфликта разрешается отдельно.
      </p>

      <input
        ref="fileInputRef"
        type="file"
        multiple
        class="hidden"
        data-testid="folder-upload-input"
        @change="onFileChange"
      />

      <Button variant="secondary" class="w-full py-3" data-testid="folder-upload-pick" @click="pick">
        <Icon name="plus" w="w-4" h="h-4" />
        Выбрать файлы
      </Button>

      <div v-if="files.length > 0" class="flex flex-col gap-1">
        <div
          v-for="(file, index) in files"
          :key="`${file.name}:${file.size}:${index}`"
          class="flex items-center gap-2 rounded-btn bg-card-bg px-3 py-2"
          data-testid="folder-upload-file"
        >
          <Icon name="file" w="w-4" h="h-4" class="shrink-0 text-fg-muted" />
          <span class="flex-1 truncate text-sm text-fg">{{ file.name }}</span>
          <span class="shrink-0 text-xs text-fg-muted tabular-nums">{{ formatSize(file.size) }}</span>
          <button
            type="button"
            class="shrink-0 text-fg-muted transition hover:text-fg"
            aria-label="Убрать файл"
            data-testid="folder-upload-remove"
            @click="removeAt(index)"
          >
            <Icon name="x" w="w-4" h="h-4" />
          </button>
        </div>

        <p class="text-xs text-fg-subtle" data-testid="folder-upload-summary">
          Файлов: {{ files.length }}, {{ formatSize(totalSize) }}
        </p>
      </div>

      <p v-else class="text-xs text-fg-subtle">Файлы ещё не выбраны.</p>
    </div>

    <template #footer>
      <div class="flex items-center justify-end gap-2">
        <Button variant="ghost" data-testid="folder-upload-cancel" @click="cancel">Отмена</Button>
        <Button variant="primary" :disabled="!canSubmit" data-testid="folder-upload-submit" @click="submit">
          {{ props.submitLabel }}
        </Button>
      </div>
    </template>
  </ModalLayout>
</template>
