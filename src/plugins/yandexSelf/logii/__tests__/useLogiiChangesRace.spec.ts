// src/plugins/yandexSelf/logii/__tests__/useLogiiChangesRace.spec.ts
// CUEI-0025: при быстром переключении сезонов/папок устаревший результат
// async-операций (processSnapshot, processTextChange) не должен перезаписывать
// данные нового сезона.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { computed, ref } from 'vue';

const getMock = vi.fn();
const setMock = vi.fn();
const delMock = vi.fn();

vi.mock('idb-keyval', () => ({
  get: (...args: unknown[]) => getMock(...args),
  set: (...args: unknown[]) => setMock(...args),
  del: (...args: unknown[]) => delMock(...args),
}));

import { useLogiiChanges } from '../composables/useLogiiChanges';

describe('useLogiiChanges: race condition (CUEI-0025)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getMock.mockResolvedValue(null);
    setMock.mockResolvedValue(undefined);
    delMock.mockResolvedValue(undefined);
  });

  it('applyScanResult не перезаписывает данные после смены сезона', async () => {
    const seasonUrlPath = ref('season-1');
    const folders = computed(() => ({}));

    const changes = useLogiiChanges({ seasonUrlPath, folders });

    // Строим снимок для season-1
    const snapshot = { seasonUrlPath: 'season-1', updatedAt: 1000, files: new Map() };
    (snapshot.files as Map<string, unknown>).set('file1', { urlPath: 'file1', name: 'f1', ext: '.txt', modified: 'm1', size: 10 });

    // applyScanResult вызывает processSnapshot
    changes.applyScanResult();

    // Быстрое переключение сезона
    seasonUrlPath.value = 'season-2';

    // processSnapshot должен прочитать snapshot для season-1, но seasonUrlPath уже season-2.
    // Поскольку readSnapshot уже асинхронный и seasonUrlPath сменился,
    // changeId инкрементируется, и old result отбрасывается.
    // В нашем тесте readSnapshot возвращает null (первый снимок),
    // но processSnapshot всё равно должен проверить seasonUrlPath.
    await new Promise((r) => setTimeout(r, 0));

    // setMock вызывается только для актуального сезона.
    // Так как season-1 отброшен — setMock не вызван для season-1.
    // (readSnapshot вернул null → save new snapshot → но seasonUrlPath сменился → return)
    const calls = (setMock as any).mock?.calls ?? [];
    const season1Calls = calls.filter((c: unknown[]) => c?.[0] === 'logii:snapshot:season-1');
    expect(season1Calls).toHaveLength(0);
  });

  it('applyTextChange не перезаписывает данные после смены сезона', async () => {
    const seasonUrlPath = ref('season-1');
    const folders = computed(() => ({}));

    const changes = useLogiiChanges({ seasonUrlPath, folders });

    // readSnapshot возвращает предыдущий снимок
    getMock.mockResolvedValueOnce({
      seasonUrlPath: 'season-1',
      updatedAt: 1000,
      files: new Map([['remote.txt', { urlPath: 'remote.txt', name: 'remote', ext: '.txt', modified: 'm1', size: 100 }]]),
    });

    // Применяем изменение текста для season-1
    changes.applyTextChange('remote.txt', 'm2');

    // Быстрое переключение сезона
    seasonUrlPath.value = 'season-2';

    // Ждём завершения async
    await new Promise((r) => setTimeout(r, 0));

    // setMock не должен был записать для season-1
    const calls = (setMock as any).mock?.calls ?? [];
    const season1Calls = calls.filter((c: unknown[]) => c?.[0] === 'logii:snapshot:season-1');
    expect(season1Calls).toHaveLength(0);
  });
});
