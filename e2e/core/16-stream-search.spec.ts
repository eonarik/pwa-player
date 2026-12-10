// e2e/core/16-stream-search.spec.ts

import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path, { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mockFileSystem, initOPFS } from '../helpers/fs-mock';
import { mockAllApis } from '../mocks/api';
import { setupPageLogs, waitForAppBootstrap } from '../helpers/test-utils';
import { readLibraryTracks } from '../helpers/logii-helpers';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const mp3Buffer = fs.readFileSync(path.resolve(__dirname, '../fixtures/mp3_15s_sample_file_236KB.mp3'));
const mp3Uint8 = new Uint8Array(mp3Buffer);

const FIXTURES = {
  'Music/Artist A/Album 1/Artist A - Track One.mp3': mp3Uint8,
  'Music/Artist A/Album 1/Artist A - Track Two.mp3': mp3Uint8,
};

interface ZvukTrackMock {
  id: string;
  title: string;
  duration: number;
  artists: Array<{ id: string; title: string }>;
  release: { title: string; image: { src: string } } | null;
}

function zvukTrack(id: string, title: string): ZvukTrackMock {
  return {
    id,
    title,
    // Длительность фикстуры ~15 сек: иначе сработает допуск duration.
    duration: 15,
    artists: [{ id: 'artist-1', title: 'Artist A' }],
    release: { title: 'Album', image: { src: 'https://example.com/cover.jpg' } },
  };
}

/** Мок поиска Звука: отвечает по запросу, чтобы работал и пакетный поиск. */
async function mockZvukSearchByQuery(page: Page, tracks: ZvukTrackMock[]): Promise<void> {
  await page.route('**/api/zvuk/search*', (route) => {
    const q = new URL(route.request().url()).searchParams.get('q') ?? '';
    const matched = tracks.filter((t) => q.includes(t.title));
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ tracks: matched, artists: [], releases: [] }),
    });
  });
}

/** Мок поиска Звука с явным маппингом: запрос -> отдаваемый кандидат. */
async function mockZvukSearchMap(page: Page, byQuery: Record<string, ZvukTrackMock[]>): Promise<void> {
  await page.route('**/api/zvuk/search*', (route) => {
    const q = new URL(route.request().url()).searchParams.get('q') ?? '';
    const entry = Object.entries(byQuery).find(([key]) => q.includes(key));
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ tracks: entry ? entry[1] : [], artists: [], releases: [] }),
    });
  });
}

async function openAlbumFolder(page: Page): Promise<void> {
  const musicRow = page.locator('[data-testid^="folder-row-"]').filter({ hasText: 'Music' });
  await expect(musicRow).toBeVisible();
  await musicRow.click();

  const artistRow = page.locator('[data-testid^="folder-row-"]').filter({ hasText: 'Artist A' });
  await expect(artistRow).toBeVisible();
  await artistRow.click();

  const albumRow = page.locator('[data-testid^="folder-row-"]').filter({ hasText: 'Album 1' });
  await expect(albumRow).toBeVisible();
  await albumRow.click();

  await expect(page.locator('[data-testid^="track-row-"]').first()).toBeVisible();
}

async function openStreamSearchFromTrackMenu(page: Page, title: string): Promise<void> {
  const row = page.locator('[data-testid^="track-row-"]').filter({ hasText: title }).first();
  await row.getByTestId('track-actions-trigger').click();
  await page.getByTestId('track-action-stream-search').click();
  await expect(page.getByTestId('stream-search-run')).toBeVisible();
}

test.describe('Поиск в стримингах (ядро)', () => {
  test.beforeEach(async ({ page }) => {
    setupPageLogs(page);
    await mockAllApis(page);
    await mockFileSystem(page, FIXTURES);
    await page.route('**/fonts.googleapis.com/**', (route) => route.abort());
    await page.route('**/fonts.gstatic.com/**', (route) => route.abort());

    await page.addInitScript(() => {
      HTMLMediaElement.prototype.play = function () {
        Object.defineProperty(this, 'paused', { value: false, configurable: true });
        this.dispatchEvent(new Event('play'));
        return Promise.resolve();
      };
      HTMLMediaElement.prototype.pause = function () {
        Object.defineProperty(this, 'paused', { value: true, configurable: true });
        this.dispatchEvent(new Event('pause'));
      };
    });

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.evaluate(async () => {
      const dbs = await (indexedDB as any).databases();
      for (const db of dbs) {
        if (db.name) indexedDB.deleteDatabase(db.name);
      }
      localStorage.clear();
      sessionStorage.clear();
    });

    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitForAppBootstrap(page);
    await initOPFS(page);

    const localCard = page.locator('[data-plugin-id="local"]');
    await localCard.getByTestId('plugin-connect').click();
    await openAlbumFolder(page);
  });

  test('меню трека применяет метаданные и добавляет источник стриминга', async ({ page }) => {
    await mockZvukSearchByQuery(page, [zvukTrack('zvuk-1', 'Track One')]);
    await openStreamSearchFromTrackMenu(page, 'Track One');

    await page.getByTestId('stream-search-run').click();
    await expect(page.getByTestId('stream-search-matches')).toBeVisible();
    await expect(page.getByTestId('stream-match-0')).toBeVisible();

    await page.getByTestId('stream-search-apply').click();

    // Модалка закрывается после применения.
    await expect(page.getByTestId('stream-search-run')).toBeHidden();

    await expect
      .poll(
        async () => {
          const tracks = await readLibraryTracks(page);
          return tracks?.find((t) => t.title === 'Track One')?.sourcesCount ?? 0;
        },
        { timeout: 10000 },
      )
      .toBe(2);
  });

  test('без совпадений показывает пустое состояние', async ({ page }) => {
    await mockZvukSearchByQuery(page, []);
    await openStreamSearchFromTrackMenu(page, 'Track One');

    await page.getByTestId('stream-search-run').click();
    await expect(page.getByTestId('stream-search-empty')).toBeVisible();
    await expect(page.getByTestId('stream-search-matches')).toBeHidden();
    await expect(page.getByTestId('stream-search-apply')).toBeDisabled();
  });

  test('закрытие модалки без применения', async ({ page }) => {
    await openStreamSearchFromTrackMenu(page, 'Track One');

    await page.getByTestId('stream-search-cancel').click();
    await expect(page.getByTestId('stream-search-run')).toBeHidden();

    await expect
      .poll(async () => {
        const tracks = await readLibraryTracks(page);
        return tracks?.find((t) => t.title === 'Track One')?.sourcesCount ?? 0;
      })
      .toBe(1);
  });

  test('незавершённая сессия восстанавливается при повторном открытии', async ({ page }) => {
    await mockZvukSearchByQuery(page, [zvukTrack('zvuk-1', 'Track One')]);
    await openStreamSearchFromTrackMenu(page, 'Track One');

    // Поиск: находится совпадение, но не применяется.
    await page.getByTestId('stream-search-run').click();
    await expect(page.getByTestId('stream-match-0')).toBeVisible();

    // Закрытие без применения.
    await page.getByTestId('stream-search-cancel').click();
    await expect(page.getByTestId('stream-search-run')).toBeHidden();

    // Повторное открытие: совпадение восстановлено из сессии.
    await openStreamSearchFromTrackMenu(page, 'Track One');
    await expect(page.getByTestId('stream-match-0')).toBeVisible();
    await expect(page.getByTestId('stream-search-pending')).toBeHidden();

    // После применения сессия очищается: повторное открытие — пустое (idle).
    await page.getByTestId('stream-search-apply').click();
    await expect(page.getByTestId('stream-search-run')).toBeHidden();

    await openStreamSearchFromTrackMenu(page, 'Track One');
    await expect(page.getByTestId('stream-search-run')).toBeVisible();
    await expect(page.getByTestId('stream-match-0')).toHaveCount(0);
  });

  test('пакетный поиск из шапки очереди находит совпадения для всех треков', async ({ page }) => {
    await mockZvukSearchByQuery(page, [zvukTrack('zvuk-1', 'Track One'), zvukTrack('zvuk-2', 'Track Two')]);

    // Клик по треку наполняет очередь двумя треками.
    await page.locator('[data-testid^="track-row-"]').filter({ hasText: 'Track One' }).first().click();
    await page.getByTestId('player-open-queue').click();
    await expect(page).toHaveURL(/\/queue/);

    await page.getByTestId('stream-search-open').click();
    await expect(page.getByTestId('stream-search-run')).toBeVisible();

    await page.getByTestId('stream-search-run').click();
    await expect(page.getByTestId('stream-match-0')).toBeVisible();
    await expect(page.getByTestId('stream-match-1')).toBeVisible();
  });

  test('повторный поиск по ненайденным: порог правится, сортировка, автовыбор точных', async ({ page }) => {
    // «wqzv kpxm tviuo» даёт сходство ~0.487 с «Track Two»: ниже дефолтного 0.75, выше 0.40.
    await mockZvukSearchMap(page, {
      'Track One': [zvukTrack('zvuk-1', 'Track One')],
      'Track Two': [zvukTrack('zvuk-2', 'wqzv kpxm tviuo')],
    });

    const queries: string[] = [];
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (url.pathname.endsWith('/api/zvuk/search')) {
        queries.push(url.searchParams.get('q') ?? '');
      }
    });

    await page.locator('[data-testid^="track-row-"]').filter({ hasText: 'Track One' }).first().click();
    await page.getByTestId('player-open-queue').click();
    await page.getByTestId('stream-search-open').click();

    // Запоминаем id треков: после применения метаданных title может измениться.
    const beforeTracks = (await readLibraryTracks(page)) ?? [];
    const t1Id = beforeTracks.find((t) => t.title === 'Track One')?.id ?? '';
    const t2Id = beforeTracks.find((t) => t.title === 'Track Two')?.id ?? '';
    expect(t1Id).not.toBe('');
    expect(t2Id).not.toBe('');

    // Первый раунд: порог 95 — точный Track One найден (100%), автовыбран.
    await page.getByTestId('stream-search-threshold').fill('95');
    await page.getByTestId('stream-search-run').click();
    await expect(page.getByTestId('stream-match-0')).toBeVisible();
    await expect(page.getByTestId('stream-match-similarity-0')).toHaveText('100%');
    await expect(page.getByTestId('stream-search-pending')).toBeVisible();
    await expect(page.getByTestId('stream-match-1')).toHaveCount(0);

    // Снять чекбокс: пользователь отменил применение этого трека.
    await page.getByTestId('stream-match-check-0').click();
    await expect(page.getByTestId('stream-search-apply')).toBeDisabled();

    // Порог вниз и повтор: второй раунд ищет только Track Two (из pending).
    queries.length = 0;
    await page.getByTestId('stream-search-threshold').fill('40');
    await page.getByTestId('stream-search-run').click();

    // Сортировка: наименее надёжные сверху.
    await expect(page.getByTestId('stream-match-0')).toBeVisible();
    await expect(page.getByTestId('stream-match-similarity-0')).toHaveText('49%');
    await expect(page.getByTestId('stream-match-1')).toBeVisible();
    await expect(page.getByTestId('stream-match-similarity-1')).toHaveText('100%');

    // Состояние чекбоксов: Track Two — не выбран (не 100%), Track One — снят в раунде 1.
    await expect(page.getByTestId('stream-search-apply')).toBeDisabled();
    await expect(page.getByTestId('stream-search-pending')).toBeHidden();
    expect(queries).toHaveLength(1);
    expect(queries[0]).toContain('Track Two');

    // Выбрать Track Two и применить. Только он получит источник стриминга.
    await page.getByTestId('stream-match-check-0').click();
    await page.getByTestId('stream-search-apply').click();
    await expect(page.getByTestId('stream-search-run')).toBeHidden();

    // Проверка по id (title Track Two мог измениться метаданными).
    await expect
      .poll(
        async () => {
          const tracks = await readLibraryTracks(page);
          const t1 = tracks?.find((t) => t.id === t1Id);
          const t2 = tracks?.find((t) => t.id === t2Id);
          return { s1: t1?.sourcesCount ?? 0, s2: t2?.sourcesCount ?? 0 };
        },
        { timeout: 10000 },
      )
      .toEqual({ s1: 1, s2: 2 });
  });
});
