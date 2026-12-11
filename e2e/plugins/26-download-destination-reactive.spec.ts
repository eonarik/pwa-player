// e2e/plugins/26-download-destination-reactive.spec.ts
// 0.36.1: реактивное обновление списка облачных источников назначения
// скачивания в DownloadDestinationPicker при активации/отключении плагинов
// через registryVersion (без перезагрузки страницы).

import { test, expect, type Page } from '@playwright/test';
import { setupPageLogs, waitForAppBootstrap } from '../helpers/test-utils';
import { mockAllApis } from '../mocks/api';

/** Нормализует начальное состояние: отключает yandex-disk, чтобы picker
 *  изначально был в режиме единственной опции (label-mode).
 */
async function normalizeInitialState(page: Page): Promise<void> {
  await page.evaluate(() =>
    (window as any).__registry?.setPluginDisconnected('yandex', true),
  );
  // Ждём реактивного обновления pickera после bump версии.
  await expect(page.getByTestId('download-destination-provider-label')).toBeVisible({
    timeout: 5000,
  });
}

test.describe('DownloadDestinationPicker: реактивный список источников (0.36.1)', () => {
  test.beforeEach(async ({ page }) => {
    setupPageLogs(page);

    await mockAllApis(page);
    await page.route('**fonts.googleapis.com/**', (r) => r.abort());
    await page.route('**fonts.gstatic.com/**', (r) => r.abort());

    // Bootstrap на '/' → переход в Settings.
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await waitForAppBootstrap(page);
    await page.goto('/settings', { waitUntil: 'domcontentloaded' });
    await waitForAppBootstrap(page);

    // Нормализуем: yandex-disk недоступен, picker = label-mode (только local).
    await normalizeInitialState(page);
  });

  test('активация плагина реактивно добавляет его в выбор назначения', async ({ page }) => {
    const picker = page.getByTestId('download-destination-provider');

    // Стартовое состояние: только локальная папка -> label, SelectMenu скрыт.
    await expect(page.getByTestId('download-destination-provider-label')).toBeVisible();
    await expect(picker).toHaveCount(0);

    // Активируем плагин «Логии» через DEV-хук реестра.
    const activatedId = await page.evaluate(() =>
      (window as any).__registry?.activatePluginByCode('logii') ?? null,
    );
    expect(activatedId).toBe('yandex-self');

    // Реактивно появляется SelectMenu (local + Логии).
    await expect(picker).toBeVisible({ timeout: 5000 });

    // Открываем выпадающий список.
    await picker.getByTestId('select-menu-trigger').click();

    // Обе опции видны.
    await expect(page.getByTestId('select-menu-option-local')).toBeVisible();
    await expect(page.getByTestId('select-menu-option-yandex-self')).toBeVisible();

    // Выбираем Логии.
    await page.getByTestId('select-menu-option-yandex-self').click();

    // Подпись обновилась на название облачного плагина.
    await expect(page.getByTestId('download-destination-label')).toContainText('Логии');
  });

  test('отключение выбранного облачного источника сбрасывает выбор на локальную папку', async ({ page }) => {
    const picker = page.getByTestId('download-destination-provider');

    // Активируем Логии.
    await page.evaluate(() => (window as any).__registry?.activatePluginByCode('logii'));
    await expect(picker).toBeVisible({ timeout: 5000 });

    // Открываем меню, выбираем Логии.
    await picker.getByTestId('select-menu-trigger').click();
    await page.getByTestId('select-menu-option-yandex-self').click();

    // Выбран облачный источник.
    await expect(page.getByTestId('download-destination-label')).toContainText('Логии');

    // Отключаем плагин через DEV-хук.
    await page.evaluate(() =>
      (window as any).__registry?.setPluginDisconnected('yandex-self', true),
    );

    // Picker реактивно сбросил выбор на локальную папку.
    await expect(page.getByTestId('download-destination-label')).toContainText(
      'Локальная папка',
      { timeout: 5000 },
    );

    // Облачных источников не осталось -> снова режим единственной опции.
    await expect(page.getByTestId('download-destination-provider-label')).toBeVisible();
    await expect(picker).toHaveCount(0);
  });
});
