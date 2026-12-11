// e2e/core/17-playlist-header.spec.ts

import { test, expect, type Page } from '@playwright/test';
import { mockFileSystem, initOPFS } from '../helpers/fs-mock';
import { mockAllApis } from '../mocks/api';
import { setupPageLogs, waitForAppBootstrap, getIDBValue } from '../helpers/test-utils';

const FIXTURES = {
  'Music/Artist A/Album 1/01 - Track 1.mp3': 'dummy-audio-data-1',
};

test.describe('Playlist Header (CUEI2)', () => {
  test.beforeEach(async ({ page }) => {
    setupPageLogs(page);
    await mockAllApis(page);
    await mockFileSystem(page, FIXTURES);
    await page.route('**/fonts.googleapis.com/**', (route) => route.abort());
    await page.route('**/fonts.gstatic.com/**', (route) => route.abort());

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.evaluate(async () => {
      const dbs = await (indexedDB as any).databases();
      for (const db of dbs) if (db.name) indexedDB.deleteDatabase(db.name);
      localStorage.clear();
      sessionStorage.clear();
    });

    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitForAppBootstrap(page);
    await initOPFS(page);

    // Подключаем локальную папку
    const localCard = page.locator('[data-plugin-id="local"]');
    await localCard.getByTestId('plugin-connect').click();

    const musicFolder = page.locator('[data-testid^="folder-row-"]').filter({ hasText: 'Music' });
    await expect(musicFolder).toBeVisible();
    await musicFolder.click();

    const artistFolder = page.locator('[data-testid^="folder-row-"]').filter({ hasText: 'Artist A' });
    await artistFolder.click();

    const albumFolder = page.locator('[data-testid^="folder-row-"]').filter({ hasText: 'Album 1' });
    await albumFolder.click();

    // Создаём плейлист с треком
    const trackRow = page.locator('[data-testid^="track-row-"]').first();
    await trackRow.getByTestId('track-actions-trigger').click();
    await page.getByTestId('playlist-submenu-toggle').click();
    await page.getByTestId('playlist-create-new').click();
    await page.getByTestId('playlist-create-input').fill('Test Playlist');
    await page.getByTestId('playlist-create-submit').click();

    // Ждём сохранения в IDB
    await expect
      .poll(async () => {
        const pl = await getIDBValue<any>(page, 'player:playlists');
        return pl?.playlists?.some((p: any) => p.name === 'Test Playlist');
      })
      .toBe(true);
  });

  test('меню действий плейлиста содержит все пункты', async ({ page }) => {
    // Переходим в плейлист
    await page.goto('/playlists');
    const playlistRow = page.locator('[data-testid^="playlist-row-"]').filter({ hasText: 'Test Playlist' });
    await playlistRow.click();

    // Открываем меню действий
    await page.getByTestId('playlist-actions-trigger').click();

    // Проверяем наличие всех пунктов
    await expect(page.getByTestId('playlist-action-share')).toBeVisible();
    await expect(page.getByTestId('playlist-action-stream-search')).toBeVisible();
    await expect(page.getByTestId('playlist-action-download')).toBeVisible();
    await expect(page.getByTestId('playlist-action-rename')).toBeVisible();
    await expect(page.getByTestId('playlist-action-delete')).toBeVisible();
  });

  test('избранное скрывает rename и delete', async ({ page }) => {
    // Переходим в избранное
    await page.goto('/playlists/playlist:favorites');

    // Открываем меню действий
    await page.getByTestId('playlist-actions-trigger').click();

    // Share и stream-search должны быть видны
    await expect(page.getByTestId('playlist-action-share')).toBeVisible();
    await expect(page.getByTestId('playlist-action-stream-search')).toBeVisible();
    await expect(page.getByTestId('playlist-action-download')).toBeVisible();

    // Rename и delete — скрыты
    await expect(page.getByTestId('playlist-action-rename')).not.toBeVisible();
    await expect(page.getByTestId('playlist-action-delete')).not.toBeVisible();
  });

  /** Переход в плейлист и открытие модалки скачивания из меню «Действия». */
  async function openDownloadModal(page: Page): Promise<void> {
    await page.goto('/playlists');
    await page.locator('[data-testid^="playlist-row-"]').filter({ hasText: 'Test Playlist' }).click();
    await page.getByTestId('playlist-actions-trigger').click();
    await page.getByTestId('playlist-action-download').click();
    await expect(page.getByTestId('download-modal-tracks')).toBeVisible();
  }

  test('пункт Скачать открывает DownloadModal со списком треков', async ({ page }) => {
    // Переходим в плейлист
    await page.goto('/playlists');
    const playlistRow = page.locator('[data-testid^="playlist-row-"]').filter({ hasText: 'Test Playlist' });
    await playlistRow.click();

    // Открываем меню и кликаем "Скачать"
    await page.getByTestId('playlist-actions-trigger').click();
    await page.getByTestId('playlist-action-download').click();

    // Проверяем элементы модалки
    await expect(page.getByTestId('download-modal-tracks')).toBeVisible();
    await expect(page.getByTestId('download-destination-picker')).toBeVisible();

    // Трек в списке (по тексту названия)
    await expect(page.getByTestId('download-modal-tracks')).toContainText('Track 1');

    // Кнопка "Скачать" disabled — трек уже имеет локальный источник
    await expect(page.getByTestId('download-modal-start')).toBeDisabled();

    // Текст "Все треки уже скачаны"
    await expect(page.getByTestId('download-modal-all-done')).toBeVisible();
  });

  test('уже скачанный трек помечен in-target и не выбирается', async ({ page }) => {
    await openDownloadModal(page);

    // Чекбоксы треков (без «выбрать все»): оба disabled
    const checkboxes = page.locator('[data-testid^="download-modal-check-"]:not([data-testid="download-modal-check-all"])');
    await expect(checkboxes).toHaveCount(1);
    await expect(checkboxes.first()).toBeDisabled();
    await expect(page.getByTestId('download-modal-status-in-target')).toBeVisible();
    await expect(page.getByTestId('download-modal-selected-count')).toContainText('0');
  });

  test('пикер назначения показывает единственный источник и фиксирует выбор', async ({ page }) => {
    await openDownloadModal(page);

    // Единственный источник (local): пикер показывает текст вместо селекта.
    await expect(page.getByTestId('download-destination-provider-label')).toContainText('Локальная папка');
    await expect(page.getByTestId('download-destination-label')).toContainText('Локальная папка');
  });

  test('переименование открывает модалку с предзаполненным именем и сохраняет', async ({ page }) => {
    await page.goto('/playlists');
    await page.locator('[data-testid^="playlist-row-"]').filter({ hasText: 'Test Playlist' }).click();

    await page.getByTestId('playlist-actions-trigger').click();
    await page.getByTestId('playlist-action-rename').click();

    const input = page.getByTestId('create-folder-input');
    await expect(input).toBeVisible();
    await expect(input).toHaveValue('Test Playlist');

    // Оставляем имя без изменений: валидация не даёт сохранить, модалка открыта.
    await page.getByTestId('create-folder-submit').click();
    await expect(input).toBeVisible();

    await input.fill('Renamed Playlist');
    await page.getByTestId('create-folder-submit').click();
    await expect(input).toHaveCount(0);

    await expect(page.locator('h1')).toContainText('Renamed Playlist');

    await expect
      .poll(async () => {
        const pl = await getIDBValue<any>(page, 'player:playlists');
        return pl?.playlists?.some((p: any) => p.name === 'Renamed Playlist');
      })
      .toBe(true);
  });

  test('отмена переименования оставляет прежнее имя', async ({ page }) => {
    await page.goto('/playlists');
    await page.locator('[data-testid^="playlist-row-"]').filter({ hasText: 'Test Playlist' }).click();

    await page.getByTestId('playlist-actions-trigger').click();
    await page.getByTestId('playlist-action-rename').click();

    const input = page.getByTestId('create-folder-input');
    await input.fill('Should Not Apply');
    await page.getByTestId('create-folder-cancel').click();
    await expect(input).toHaveCount(0);

    await expect(page.locator('h1')).toContainText('Test Playlist');
  });

  test('удаление плейлиста через меню подтверждается', async ({ page }) => {
    // Переходим в плейлист
    await page.goto('/playlists');
    const playlistRow = page.locator('[data-testid^="playlist-row-"]').filter({ hasText: 'Test Playlist' });
    await playlistRow.click();
    await expect(page).toHaveURL(/\/playlists\/[0-9a-f-]+$/);

    // Отклоняем подтверждение: плейлист остаётся на месте
    page.once('dialog', (dialog) => dialog.dismiss());
    await page.getByTestId('playlist-actions-trigger').click();
    await page.getByTestId('playlist-action-delete').click();
    await expect(page).toHaveURL(/\/playlists\/[0-9a-f-]+$/);

    // Подтверждаем: плейлист удаляется, возврат к списку
    page.once('dialog', (dialog) => dialog.accept());
    await page.getByTestId('playlist-actions-trigger').click();
    await page.getByTestId('playlist-action-delete').click();
    await expect(page).toHaveURL('/playlists');
  });
});
