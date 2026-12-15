// e2e/plugins/25-disk-crud.spec.ts

import { test, expect, type Page } from '@playwright/test';
import { setupPageLogs, waitForAppBootstrap } from '../helpers/test-utils';
import type { DiskItem } from '../helpers/logii-helpers';

/** Stateful mock для Яндекс.Диска с поддержкой write-операций. */
interface YandexDiskState {
  diskTree: Record<string, DiskItem[]>;
  writes: Array<{ method: string; path: string; body?: unknown }>;
}

async function mockYandexDiskCrud(page: Page, tree: Record<string, DiskItem[]>): Promise<YandexDiskState> {
  const writes: YandexDiskState['writes'] = [];

  // Auth
  await page.route('**/api/auth/me', (r) =>
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ authenticated: true }) }),
  );

  // GET /resources — stateful
  await page.route('**/api/disk/resources**', async (route) => {
    const url = new URL(route.request().url());
    const rawPath = url.searchParams.get('path') ?? '/';
    const clean = rawPath.replace(/^disk:\//, '').replace(/^\/+/, '').replace(/\/+$/, '');
    const items = tree[clean] ?? [];
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        items: items.map((i) => ({
          type: i.type,
          name: i.name,
          path: i.path,
          isAudio: i.isAudio ?? false,
        })),
      }),
    });
  });

  // POST /folder — create folder
  await page.route('**/api/disk/folder', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    const body = (await route.request().postDataJSON()) as { path: string; name: string };
    const clean = (body.path ?? '/')
      .replace(/^disk:\//, '')
      .replace(/^\/+/, '')
      .replace(/\/+$/, '');
    const name = body.name;
    writes.push({ method: 'POST', path: '/folder', body: { path: clean, name } });

    if (!tree[clean]) tree[clean] = [];
    if (tree[clean].some((i) => i.name === name)) {
      return route.fulfill({
        status: 409,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Папка уже существует' }),
      });
    }

    const fullPath = clean ? `${clean}/${name}` : name;
    tree[clean].push({ type: 'dir', name, path: `disk:/${fullPath}` });
    tree[fullPath] = [];

    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ok: true, path: `disk:/${fullPath}` }),
    });
  });

  // DELETE /resource
  await page.route('**/api/disk/resource**', async (route) => {
    if (route.request().method() !== 'DELETE') return route.fallback();
    const url = new URL(route.request().url());
    const rawPath = url.searchParams.get('path') ?? '';
    const clean = rawPath.replace(/^disk:\//, '').replace(/^\/+/, '').replace(/\/+$/, '');
    writes.push({ method: 'DELETE', path: '/resource', body: { path: clean } });

    const segments = clean.split('/');
    const name = segments.pop()!;
    const parentPath = segments.join('/');
    const parentItems = tree[parentPath] ?? [];
    const idx = parentItems.findIndex((i) => i.name === name);
    if (idx === -1) {
      return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'Not found' }) });
    }

    const item = parentItems[idx];
    parentItems.splice(idx, 1);

    if (item.type === 'dir') {
      const prefix = clean + '/';
      for (const key of Object.keys(tree)) {
        if (key === clean || key.startsWith(prefix)) {
          delete tree[key];
        }
      }
    }

    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
  });

  // POST /move
  await page.route('**/api/disk/move', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    const body = (await route.request().postDataJSON()) as { fromPath: string; toPath: string };
    const cleanFrom = (body.fromPath ?? '').replace(/^disk:\//, '').replace(/^\/+/, '');
    const cleanTo = (body.toPath ?? '').replace(/^disk:\//, '').replace(/^\/+/, '');
    writes.push({ method: 'POST', path: '/move', body: { fromPath: cleanFrom, toPath: cleanTo } });

    const fromSegments = cleanFrom.split('/');
    const fromName = fromSegments.pop()!;
    const fromParent = fromSegments.join('/');
    const fromItems = tree[fromParent] ?? [];
    const fromIdx = fromItems.findIndex((i) => i.name === fromName);
    if (fromIdx === -1) {
      return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'Not found' }) });
    }

    const toSegments = cleanTo.split('/');
    const toName = toSegments.pop()!;
    const toParent = toSegments.join('/');
    if (!tree[toParent]) tree[toParent] = [];
    if (tree[toParent].some((i) => i.name === toName)) {
      return route.fulfill({
        status: 409,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Уже существует' }),
      });
    }

    const item = fromItems[fromIdx];
    fromItems.splice(fromIdx, 1);
    item.name = toName;
    item.path = `disk:/${cleanTo}`;
    tree[toParent].push(item);

    if (item.type === 'dir') {
      const oldPrefix = cleanFrom;
      const newPrefix = cleanTo;
      const updates: Array<{ oldKey: string; newKey: string }> = [];
      for (const key of Object.keys(tree)) {
        if (key === oldPrefix) updates.push({ oldKey: key, newKey: newPrefix });
        else if (key.startsWith(oldPrefix + '/')) updates.push({ oldKey: key, newKey: newPrefix + key.slice(oldPrefix.length) });
      }
      for (const { oldKey, newKey } of updates) {
        if (oldKey === newKey) continue;
        tree[newKey] = tree[oldKey];
        delete tree[oldKey];
      }
      for (const [key, items] of Object.entries(tree)) {
        if (!key.startsWith(newPrefix) && key !== newPrefix) continue;
        for (const it of items) {
          it.path = key ? `disk:/${key}/${it.name}` : it.name;
        }
      }
    }

    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ok: true }),
    });
  });

  // PUT /upload — имя занято -> 409 { exists: true }, если не overwrite
  await page.route('**/api/disk/upload**', async (route) => {
    if (route.request().method() !== 'PUT') return route.fallback();

    const url = new URL(route.request().url());
    const rawPath = url.searchParams.get('path') ?? '';
    const name = url.searchParams.get('name') ?? '';
    const overwrite = url.searchParams.get('overwrite') === '1';
    const clean = rawPath
      .replace(/^disk:\//, '')
      .replace(/^\/+/, '')
      .replace(/\/+$/, '');
    writes.push({ method: 'PUT', path: '/upload', body: { path: clean, name, overwrite } });

    if (!tree[clean]) tree[clean] = [];

    const audioExts = ['.mp3', '.flac', '.wav', '.ogg', '.m4a', '.aac', '.opus', '.wma'];
    const lower = name.toLowerCase();
    const isAudio = audioExts.some((ext) => lower.endsWith(ext));
    const exists = tree[clean].some((i) => i.name === name);

    if (exists && !overwrite) {
      return route.fulfill({
        status: 409,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Файл уже существует', exists: true }),
      });
    }

    if (!exists) {
      tree[clean].push({
        type: 'file',
        name,
        path: clean ? `${clean}/${name}` : name,
        isAudio,
      });
    }

    const fullPath = clean ? `${clean}/${name}` : name;
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ path: `disk:/${fullPath}` }),
    });
  });

  // Download
  await page.route('**/api/disk/download**', (route) => route.fulfill({ status: 200, body: 'dummy-audio' }));

  // Health
  await page.route('**/api/health', (r) => r.fulfill({ status: 200, body: JSON.stringify({ ok: true }) }));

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

  return { diskTree: tree, writes };
}

/** Bootstrap: чистит IDB, ставит editMode, открывает Диск. */
async function bootstrapYandexDisk(page: Page): Promise<void> {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.evaluate(async () => {
    const dbs = await (indexedDB as any).databases();
    for (const db of dbs) if (db.name) indexedDB.deleteDatabase(db.name);
    localStorage.clear();
    localStorage.setItem('plugin-activated:yandex', 'true');
    localStorage.setItem('yandex:editMode', 'true');
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitForAppBootstrap(page);

  const diskCard = page.locator('[data-plugin-id="yandex"]');
  await expect(diskCard).toBeVisible();
  const openBtn = diskCard.getByTestId('plugin-open');
  if (await openBtn.isVisible().catch(() => false)) {
    await openBtn.click();
  } else {
    await diskCard.getByTestId('plugin-connect').click();
  }
  await expect(page).toHaveURL(/\/folder\/yandex/);

  // Ждём появления корневой папки плагина в library
  await expect
    .poll(
      async () => {
        return page.evaluate(() => {
          const fn = (window as unknown as { __library?: () => unknown }).__library;
          if (!fn) return false;
          const lib = fn() as { folders: Record<string, { pluginId: string; urlPath: string }> };
          return Object.values(lib.folders).some((f) => f.pluginId === 'yandex' && f.urlPath === '');
        });
      },
      { timeout: 15000 },
    )
    .toBe(true);
}

/** Открыть папку по имени из списка и дождаться навигации в неё. */
async function openFolder(page: Page, folderName: string): Promise<void> {
  const row = page.locator('[data-testid^="folder-row-"]').filter({ hasText: new RegExp(`^${folderName}`) }).first();
  await expect(row).toBeVisible({ timeout: 10000 });

  // Ожидаемый URL после перехода: текущий путь + сегмент имени (пробел -> %20).
  const expectedRe = new RegExp(`/folder/yandex/(?:.*\\/)?${folderName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '%20')}$`);

  // Навигация асинхронна (скан + router.push), поэтому кликаем и ждём смены URL,
  // при необходимости повторяя клик по «отлипшему» узлу виртуализированного списка.
  for (let attempt = 0; attempt < 3; attempt++) {
    await row.click({ force: true });
    try {
      await expect(page).toHaveURL(expectedRe, { timeout: 4000 });
      return;
    } catch {
      if (attempt === 2) throw new Error(`Не удалось открыть папку "${folderName}"`);
      await row.waitFor({ state: 'visible', timeout: 5000 });
    }
  }
}

test.describe('Yandex Disk: CRUD (edit-mode)', () => {
  test.beforeEach(async ({ page }) => {
    setupPageLogs(page);
    await page.route('**/fonts.googleapis.com/**', (r) => r.abort());
    await page.route('**/fonts.gstatic.com/**', (r) => r.abort());
  });

  test('создаёт папку внутри Music и переходит в неё', async ({ page }) => {
    const tree: Record<string, DiskItem[]> = {
      '': [{ type: 'dir', name: 'Music', path: 'disk:/Music' }],
      'Music': [{ type: 'dir', name: 'Album 1', path: 'disk:/Music/Album 1' }],
    };

    const { diskTree, writes } = await mockYandexDiskCrud(page, tree);
    await bootstrapYandexDisk(page);

    // Toggle edit-mode включён по дефолту
    const toggle = page.locator('[data-testid="folder-toggle-disk-edit-mode"]');
    await expect(toggle).toBeVisible();

    // Создание папки внутри Music
    await openFolder(page, 'Music');
    await expect(page).toHaveURL(/\/folder\/yandex\/Music$/);

    await page.getByTestId('folder-actions-trigger').click();
    await page.getByTestId('folder-action-disk-create-folder').click();
    await page.getByTestId('create-folder-input').fill('Album 2');
    await page.getByTestId('create-folder-submit').click();

    // Переход в новую папку
    await expect(page).toHaveURL(/\/folder\/yandex\/Music\/Album%202$/);

    // Папка создана в моке
    expect(diskTree['Music'].some((i) => i.name === 'Album 2')).toBe(true);
    expect(diskTree['Music/Album 2']).toEqual([]);
    expect(writes.some((w) => w.method === 'POST' && w.path === '/folder')).toBe(true);
  });

  test('не создаёт дубликат папки', async ({ page }) => {
    const tree: Record<string, DiskItem[]> = {
      '': [{ type: 'dir', name: 'Music', path: 'disk:/Music' }],
      'Music': [{ type: 'dir', name: 'Album 1', path: 'disk:/Music/Album 1' }],
    };

    await mockYandexDiskCrud(page, tree);
    await bootstrapYandexDisk(page);
    await openFolder(page, 'Music');

    await page.getByTestId('folder-actions-trigger').click();
    await page.getByTestId('folder-action-disk-create-folder').click();
    await page.getByTestId('create-folder-input').fill('Album 1');
    await page.getByTestId('create-folder-submit').click();

    await expect(page.getByText('Папка уже существует')).toBeVisible({ timeout: 5000 });
  });

  test('переименовывает папку', async ({ page }) => {
    const tree: Record<string, DiskItem[]> = {
      '': [{ type: 'dir', name: 'Music', path: 'disk:/Music' }],
      'Music': [{ type: 'dir', name: 'Album 1', path: 'disk:/Music/Album 1' }],
      'Music/Album 1': [{ type: 'file', name: 'song.mp3', path: 'disk:/Music/Album 1/song.mp3', isAudio: true }],
    };

    const { diskTree, writes } = await mockYandexDiskCrud(page, tree);
    await bootstrapYandexDisk(page);

    // В корневой папке переименование недоступно (нет parentId)
    await expect(page.getByTestId('folder-action-disk-rename-folder')).toHaveCount(0);

    // Заходим в Music → Album 1 (openFolder сам ждёт навигации)
    await openFolder(page, 'Music');
    await openFolder(page, 'Album 1');

    await page.getByTestId('folder-actions-trigger').click();
    await page.getByTestId('folder-action-disk-rename-folder').click();
    await page.getByTestId('create-folder-input').fill('Renamed 1');
    await page.getByTestId('create-folder-submit').click();

    expect(writes.some((w) => w.method === 'POST' && w.path === '/move')).toBe(true);
    const moveWrite = writes.find((w) => w.method === 'POST' && w.path === '/move');
    // Переименование = move внутри того же родителя с новым именем
    expect(moveWrite?.body).toMatchObject({ toPath: 'Music/Renamed 1' });
    expect(diskTree['Music'].some((i) => i.name === 'Renamed 1')).toBe(true);
    expect(diskTree['Music'].some((i) => i.name === 'Album 1')).toBe(false);
  });

  test('удаляет папку после подтверждения', async ({ page }) => {
    const tree: Record<string, DiskItem[]> = {
      '': [{ type: 'dir', name: 'Music', path: 'disk:/Music' }],
      'Music': [{ type: 'dir', name: 'Album 1', path: 'disk:/Music/Album 1' }],
      'Music/Album 1': [],
    };

    const { diskTree, writes } = await mockYandexDiskCrud(page, tree);
    await bootstrapYandexDisk(page);

    await openFolder(page, 'Music');
    await openFolder(page, 'Album 1');

    page.once('dialog', (d) => d.accept());
    await page.getByTestId('folder-actions-trigger').click();
    await page.getByTestId('folder-action-disk-delete-folder').click();

    // Навигация к родителю (Music)
    await expect(page).toHaveURL(/\/folder\/yandex\/Music$/);
    expect(writes.some((w) => w.method === 'DELETE')).toBe(true);
    expect(diskTree['Music'].some((i) => i.name === 'Album 1')).toBe(false);
  });

  test('перемещает папку в другую через дерево-пикер', async ({ page }) => {
    const tree: Record<string, DiskItem[]> = {
      '': [
        { type: 'dir', name: 'Music', path: 'disk:/Music' },
        { type: 'dir', name: 'Archive', path: 'disk:/Archive' },
      ],
      'Music': [{ type: 'dir', name: 'Album 1', path: 'disk:/Music/Album 1' }],
      'Music/Album 1': [],
      'Archive': [],
    };

    const { diskTree, writes } = await mockYandexDiskCrud(page, tree);
    await bootstrapYandexDisk(page);

    await openFolder(page, 'Music');
    await openFolder(page, 'Album 1');

    await page.getByTestId('folder-actions-trigger').click();
    await page.getByTestId('folder-action-disk-move-folder').click();

    // Дерево свёрнуто: раскрываем корень, затем выбираем Archive
    const rootRow = page.locator('[data-testid^="move-picker-folder-"]').filter({ hasText: 'Яндекс.Диск' });
    await rootRow.locator('[data-testid^="move-picker-toggle-"]').click();
    const archiveOption = page.locator('[data-testid^="move-picker-folder-"]').filter({ hasText: 'Archive' }).first();
    await expect(archiveOption).toBeVisible({ timeout: 10000 });
    await archiveOption.click();
    await page.getByTestId('folder-tree-picker-confirm').click();

    expect(writes.some((w) => w.method === 'POST' && w.path === '/move')).toBe(true);
    expect(diskTree['Archive'].some((i) => i.name === 'Album 1')).toBe(true);
    expect(diskTree['Music'].some((i) => i.name === 'Album 1')).toBe(false);
  });

  test('удаление и перемещение трека', async ({ page }) => {
    const tree: Record<string, DiskItem[]> = {
      '': [{ type: 'dir', name: 'Music', path: 'disk:/Music' }],
      'Music': [
        { type: 'file', name: 'song1.mp3', path: 'disk:/Music/song1.mp3', isAudio: true },
        { type: 'file', name: 'song2.mp3', path: 'disk:/Music/song2.mp3', isAudio: true },
      ],
    };

    const { diskTree, writes } = await mockYandexDiskCrud(page, tree);
    await bootstrapYandexDisk(page);

    // Открываем Music
    await openFolder(page, 'Music');

    // Ждём оба файла (rows только у файлов, track-row-id уникален)
    const song1 = page.locator('[data-testid^="track-row-"]').filter({ hasText: 'song1' }).first();
    const song2 = page.locator('[data-testid^="track-row-"]').filter({ hasText: 'song2' }).first();
    await expect(song1).toBeVisible({ timeout: 10000 });
    await expect(song2).toBeVisible({ timeout: 10000 });

    // --- Удаление трека ---
    page.once('dialog', (d) => d.accept());
    await song1.getByTestId('track-actions-trigger').click();
    await page.getByTestId('track-action-disk-delete-file').click();

    expect(writes.some((w) => w.method === 'DELETE')).toBe(true);
    expect(diskTree['Music'].some((i) => i.name === 'song1.mp3')).toBe(false);

    // --- Перемещение трека ---
    await song2.getByTestId('track-actions-trigger').click();
    await page.getByTestId('track-action-disk-move-file').click();

    // Дерево пикера: корневая папка диска (depth 0) и Music (depth 1)
    const rootOption = page.locator('[data-testid^="move-picker-folder-"]').filter({ hasText: 'Яндекс.Диск' }).first();
    await expect(rootOption).toBeVisible({ timeout: 10000 });
    await rootOption.click();
    await page.getByTestId('folder-tree-picker-confirm').click();

    expect(writes.some((w) => w.method === 'POST' && w.path === '/move')).toBe(true);
  });

  test('toggle edit-mode выключает CRUD', async ({ page }) => {
    const tree: Record<string, DiskItem[]> = {
      '': [{ type: 'dir', name: 'Music', path: 'disk:/Music' }],
      'Music': [{ type: 'file', name: 'song.mp3', path: 'disk:/Music/song.mp3', isAudio: true }],
    };

    await mockYandexDiskCrud(page, tree);
    await bootstrapYandexDisk(page);

    // Выключаем edit-mode в корне
    const toggle = page.locator('[data-testid="folder-toggle-disk-edit-mode"]');
    await expect(toggle).toBeVisible();
    await toggle.click();

    // Заходим в Music — там тоже нет CRUD-экшенов в header
    await openFolder(page, 'Music');
    await page.getByTestId('folder-actions-trigger').click();
    await expect(page.getByTestId('folder-action-disk-create-folder')).toHaveCount(0);
    await expect(page.getByTestId('folder-action-disk-delete-folder')).toHaveCount(0);

    // Трек: нет delete/move
    const row = page.locator('[data-testid^="track-row-"]').filter({ hasText: 'song' }).first();
    await expect(row).toBeVisible({ timeout: 10000 });
    await row.getByTestId('track-actions-trigger').click();
    await expect(page.getByTestId('track-action-disk-delete-file')).toHaveCount(0);
    await expect(page.getByTestId('track-action-disk-move-file')).toHaveCount(0);
  });

  test('дерево перемещения свёрнуто и раскрывается по тогглу', async ({ page }) => {
    const tree: Record<string, DiskItem[]> = {
      '': [
        { type: 'dir', name: 'Music', path: 'disk:/Music' },
        { type: 'dir', name: 'Other', path: 'disk:/Other' },
      ],
      'Music': [{ type: 'dir', name: 'Album 1', path: 'disk:/Music/Album 1' }],
      'Music/Album 1': [],
      'Other': [],
    };

    const { diskTree, writes } = await mockYandexDiskCrud(page, tree);
    await bootstrapYandexDisk(page);

    // Перемещаем Music: openFolder Music → header move
    await openFolder(page, 'Music');
    await expect(page).toHaveURL(/\/folder\/yandex\/Music$/, { timeout: 15000 });

    await page.getByTestId('folder-actions-trigger').click();
    await expect(page.getByTestId('folder-action-disk-move-folder')).toBeVisible({ timeout: 5000 });
    await page.getByTestId('folder-action-disk-move-folder').click();

    // Свёрнуто: видны только корни (Яндекс.Диск), Music/Other скрыты
    const musicRow = page.locator('[data-testid^="move-picker-folder-"]').filter({ hasText: 'Music' });
    const otherRow = page.locator('[data-testid^="move-picker-folder-"]').filter({ hasText: 'Other' });
    const rootRow = page.locator('[data-testid^="move-picker-folder-"]').filter({ hasText: 'Яндекс.Диск' });
    await expect(rootRow).toBeVisible();
    await expect(musicRow).not.toBeVisible();
    await expect(otherRow).not.toBeVisible();

    // Раскрываем корень — Music (muted, объект перемещения) и Other (доступна)
    await rootRow.locator('[data-testid^="move-picker-toggle-"]').click();
    await expect(musicRow).toBeVisible();
    await expect(otherRow).toBeVisible();
    await expect(musicRow).toHaveAttribute('aria-disabled', 'true');
    await expect(musicRow.locator('text=объект перемещения')).toBeVisible();

    // Текущий родитель (корень) — muted «уже здесь»
    await expect(rootRow).toHaveAttribute('aria-disabled', 'true');
    await expect(rootRow.locator('text=уже здесь')).toBeVisible();

    // Раскрываем Music — Album 1 (muted, внутри перемещаемой папки)
    await musicRow.locator('[data-testid^="move-picker-toggle-"]').click();
    const albumRow = page.locator('[data-testid^="move-picker-folder-"]').filter({ hasText: 'Album 1' });
    await expect(albumRow).toBeVisible();
    await expect(albumRow).toHaveAttribute('aria-disabled', 'true');
    await expect(albumRow.locator('text=внутри перемещаемой папки')).toBeVisible();

    // Выбрать muted нельзя — confirm disabled
    const confirmBtn = page.getByTestId('folder-tree-picker-confirm');
    await musicRow.click();
    await albumRow.click();
    await expect(confirmBtn).toBeDisabled();

    // Выбираем Other (доступна) → подтверждаем
    await otherRow.click();
    await expect(confirmBtn).toBeEnabled();
    await confirmBtn.click();

    expect(writes.some((w) => w.method === 'POST' && w.path === '/move')).toBe(true);
    expect(diskTree['Other'].some((i) => i.name === 'Music')).toBe(true);
    expect(diskTree[''].some((i) => i.name === 'Music')).toBe(false);
  });

  test('кнопка «Переместить в...» скрыта, когда некуда перемещать', async ({ page }) => {
    const tree: Record<string, DiskItem[]> = {
      '': [{ type: 'dir', name: 'Music', path: 'disk:/Music' }],
      'Music': [],
    };

    await mockYandexDiskCrud(page, tree);
    await bootstrapYandexDisk(page);

    // Music — единственная папка в корне; переместить её некуда
    await openFolder(page, 'Music');

    await page.getByTestId('folder-actions-trigger').click();
    await expect(page.getByTestId('folder-action-disk-move-folder')).toHaveCount(0);
  });

  test('загружает файл с устройства в текущую папку', async ({ page }) => {
    const tree: Record<string, DiskItem[]> = {
      '': [{ type: 'dir', name: 'Music', path: 'disk:/Music' }],
      'Music': [],
    };

    const { diskTree, writes } = await mockYandexDiskCrud(page, tree);
    await bootstrapYandexDisk(page);
    await openFolder(page, 'Music');

    await page.getByTestId('folder-actions-trigger').click();
    await page.getByTestId('folder-action-disk-upload-files').click();

    // Пока файлы не выбраны — подтверждение недоступно
    await expect(page.getByTestId('folder-upload-submit')).toBeDisabled();

    await page.getByTestId('folder-upload-input').setInputFiles({
      name: 'uploaded.mp3',
      mimeType: 'audio/mpeg',
      buffer: Buffer.from('dummy-audio'),
    });
    await expect(page.getByTestId('folder-upload-file')).toHaveCount(1);
    await expect(page.getByTestId('folder-upload-submit')).toBeEnabled();

    await page.getByTestId('folder-upload-submit').click();

    // Файл ушёл в транспорт и появился в папке после force-скана
    expect(writes.some((w) => w.method === 'PUT' && w.path === '/upload')).toBe(true);
    expect(diskTree['Music'].some((i) => i.name === 'uploaded.mp3')).toBe(true);
    const uploadedRow = page.locator('[data-testid^="track-row-"]').filter({ hasText: 'uploaded' }).first();
    await expect(uploadedRow).toBeVisible({ timeout: 10000 });
  });

  test('конфликт имени: «Переименовать» сохраняет файл под суффиксом -2', async ({ page }) => {
    const tree: Record<string, DiskItem[]> = {
      '': [{ type: 'dir', name: 'Music', path: 'disk:/Music' }],
      'Music': [{ type: 'file', name: 'song.mp3', path: 'disk:/Music/song.mp3', isAudio: true }],
    };

    const { diskTree, writes } = await mockYandexDiskCrud(page, tree);
    await bootstrapYandexDisk(page);
    await openFolder(page, 'Music');

    await page.getByTestId('folder-actions-trigger').click();
    await page.getByTestId('folder-action-disk-upload-files').click();
    await page.getByTestId('folder-upload-input').setInputFiles({
      name: 'song.mp3',
      mimeType: 'audio/mpeg',
      buffer: Buffer.from('dummy-audio'),
    });
    await page.getByTestId('folder-upload-submit').click();

    // Первая попытка -> 409, модалка конфликта
    await expect(page.getByTestId('upload-conflict-rename')).toBeVisible({ timeout: 10000 });
    await page.getByTestId('upload-conflict-rename').click();

    const uploads = writes.filter((w) => w.path === '/upload');
    expect(uploads).toHaveLength(2);
    expect(uploads[1]?.body).toMatchObject({ name: 'song-2.mp3', overwrite: false });
    expect(diskTree['Music'].some((i) => i.name === 'song-2.mp3')).toBe(true);
  });
});
