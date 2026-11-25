// src/plugins/shared/useEditMode.spec.ts

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { useEditMode } from './useEditMode';

function storeStub() {
  const map = new Map<string, string>();
  return {
    getItem: vi.fn((k: string) => map.get(k) ?? null),
    setItem: vi.fn((k: string, v: string) => map.set(k, v)),
    map,
  };
}

describe('useEditMode', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    const stub = storeStub();
    vi.stubGlobal('localStorage', stub);
  });

  it('returns false when nothing stored', () => {
    const { isEditMode } = useEditMode('disk:editMode');
    expect(isEditMode.value).toBe(false);
  });

  it('hydrates true from localStorage', () => {
    localStorage.setItem('disk:editMode', 'true');
    const { isEditMode } = useEditMode('disk:editMode');
    expect(isEditMode.value).toBe(true);
  });

  it('persists value change to localStorage', async () => {
    const { isEditMode } = useEditMode('disk:editMode');
    isEditMode.value = true;
    await nextTick();
    expect(localStorage.setItem).toHaveBeenCalledWith('disk:editMode', 'true');
  });
});
