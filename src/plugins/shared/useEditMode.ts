// src/plugins/shared/useEditMode.ts

import { ref, watch, type Ref } from 'vue';

/**
 * Хранит и переключает булев флаг с сохранением в localStorage.
 * @param key — ключ localStorage (например, 'logii:editMode' или 'yandexDisk:editMode').
 */
export function useEditMode(key: string): { isEditMode: Ref<boolean> } {
  let stored = null;
  try {
    stored = localStorage.getItem(key);
  } catch {
    // ignore SecurityError
  }

  const isEditMode = ref(stored === 'true');

  watch(isEditMode, (value) => {
    try {
      localStorage.setItem(key, String(value));
    } catch {
      // ignore SecurityError
    }
  });

  return { isEditMode };
}
