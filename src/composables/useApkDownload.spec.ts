// src/composables/useApkDownload.spec.ts

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { defineComponent, h } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';
import { APK_DOWNLOAD_PATH, isApkAvailable, useApkDownload } from './useApkDownload';

const { isNativePlatform } = vi.hoisted(() => ({ isNativePlatform: vi.fn(() => false) }));

vi.mock('@/services/platform', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/platform')>();
  return { ...actual, isNativePlatform };
});

function okResponse(): Response {
  return { ok: true } as Response;
}

function notFoundResponse(): Response {
  return { ok: false } as Response;
}

/** Монтирует пустой компонент, чтобы отработал onMounted композабла. */
async function mountComposable(): Promise<ReturnType<typeof useApkDownload>> {
  let result: ReturnType<typeof useApkDownload> | undefined;
  mount(
    defineComponent({
      setup() {
        result = useApkDownload();
        return () => h('div');
      },
    }),
  );
  await flushPromises();
  if (!result) throw new Error('композабл не инициализирован');
  return result;
}

describe('isApkAvailable', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('опрашивает путь APK методом HEAD', async () => {
    const request = vi.fn().mockResolvedValue(okResponse());

    await expect(isApkAvailable(APK_DOWNLOAD_PATH, request)).resolves.toBe(true);

    expect(request).toHaveBeenCalledWith(APK_DOWNLOAD_PATH, {
      method: 'HEAD',
      cache: 'no-store',
    });
  });

  it('возвращает false, если файл не опубликован', async () => {
    const request = vi.fn().mockResolvedValue(notFoundResponse());

    await expect(isApkAvailable(APK_DOWNLOAD_PATH, request)).resolves.toBe(false);
  });

  it('возвращает false при сетевой ошибке', async () => {
    const request = vi.fn().mockRejectedValue(new Error('offline'));

    await expect(isApkAvailable(APK_DOWNLOAD_PATH, request)).resolves.toBe(false);
  });
});

describe('useApkDownload', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    isNativePlatform.mockReturnValue(false);
  });

  it('показывает ссылку в вебе, если файл есть', async () => {
    const fetchMock = vi.fn().mockResolvedValue(okResponse());
    vi.stubGlobal('fetch', fetchMock);

    const { available } = await mountComposable();

    expect(available.value).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    vi.unstubAllGlobals();
  });

  it('скрывает ссылку в вебе, если файла нет', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(notFoundResponse()));

    const { available } = await mountComposable();

    expect(available.value).toBe(false);

    vi.unstubAllGlobals();
  });

  it('в APK не запрашивает файл', async () => {
    isNativePlatform.mockReturnValue(true);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const { available } = await mountComposable();

    expect(available.value).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();

    vi.unstubAllGlobals();
  });
});
