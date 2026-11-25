// src/plugins/yandexSelf/logii/composables/useEditMode.ts

import { useEditMode as useSharedEditMode } from '../../../shared/useEditMode';

export function useEditMode(): ReturnType<typeof useSharedEditMode> {
  return useSharedEditMode('logii:editMode');
}
