// src/services/localFiles/registry.spec.ts

import { beforeEach, describe, expect, it, vi } from 'vitest';

const { isNativePlatform } = vi.hoisted(() => ({
  isNativePlatform: vi.fn(() => false),
}));

vi.mock('@/services/platform', () => ({ isNativePlatform }));
vi.mock('./fsa', () => ({
  fsaDirApi: { id: 'fsa', supported: true },
  fsaFileApi: { id: 'fsa', read: vi.fn() },
  toDirRef: vi.fn(),
  toFileRef: vi.fn(),
}));
vi.mock('./saf', () => ({
  safDirApi: { id: 'saf', supported: true },
  safFileApi: { id: 'saf', read: vi.fn() },
}));

import { initLocalFiles, localDirs, localFiles } from './index';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('initLocalFiles', () => {
  it('выбирает SAF на нативной платформе', async () => {
    isNativePlatform.mockReturnValue(true);

    await initLocalFiles();

    expect(localDirs().id).toBe('saf');
    expect(localFiles().id).toBe('saf');
  });

  it('выбирает FSA в браузере', async () => {
    isNativePlatform.mockReturnValue(false);

    await initLocalFiles();

    expect(localDirs().id).toBe('fsa');
    expect(localFiles().id).toBe('fsa');
  });
});
