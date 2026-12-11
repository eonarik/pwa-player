// src/services/download/uploadConflict.ts

import { modalService } from '@/services/ui/ModalService';

export type UploadConflictChoice = 'overwrite' | 'rename' | 'cancel';

export interface UploadConflictResult {
  choice: UploadConflictChoice;
  applyToAll: boolean;
}

interface BatchState {
  applyToAll: boolean;
  choice: UploadConflictChoice | null;
}

/**
 * Разрешение конфликта имён при загрузке в облако.
 *
 * В батче пользователь может выбрать «применить ко всем»: решение
 * запоминается на время батча и не спрашивается снова.
 */
class UploadConflictService {
  private static instance: UploadConflictService | null = null;

  private batch: BatchState | null = null;

  static getInstance(): UploadConflictService {
    if (!UploadConflictService.instance) {
      UploadConflictService.instance = new UploadConflictService();
    }
    return UploadConflictService.instance;
  }

  beginBatch(): void {
    this.batch = { applyToAll: false, choice: null };
  }

  endBatch(): void {
    this.batch = null;
  }

  async resolve(fileName: string, folderName: string): Promise<UploadConflictChoice> {
    if (this.batch?.applyToAll && this.batch.choice) return this.batch.choice;

    const result = await modalService
      .show<UploadConflictResult>({
        title: 'Файл уже существует',
        type: 'custom',
        component: () => import('@/components/download/UploadConflictModal.vue'),
        props: { fileName, folderName },
        disableBackdropClose: true,
      })
      .catch(() => null);

    if (!result) return 'cancel';

    if (result.applyToAll && this.batch) {
      this.batch.applyToAll = true;
      this.batch.choice = result.choice;
    }
    return result.choice;
  }
}

export const uploadConflictService = UploadConflictService.getInstance();
