// src/plugins/yandexSelf/YandexSelfService.spec.ts

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ show: vi.fn() }));

vi.mock('@/services/ui/ModalService', () => ({ modalService: { show: mocks.show } }));
vi.mock('@/services/platform', () => ({ isNativePlatform: () => true }));

// API_BASE вычисляется при загрузке модуля: адрес сервера стабим до импорта.
vi.stubEnv('VITE_API_BASE_URL', 'https://192.168.0.105:3000');

const { YandexSelfService } = await import('./YandexSelfService');
const { loadSelfToken, saveSelfToken } = await import('./selfTokenStore');

const BASE = 'https://192.168.0.105:3000';
const service = YandexSelfService.getInstance();

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

beforeEach(() => {
  localStorage.clear();
  mocks.show.mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('YandexSelfService: вход в APK', () => {
  it('login идёт на адрес сервера и сохраняет self-токен', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(401, { error: 'Unauthorized' }))
      .mockResolvedValueOnce(jsonResponse(200, { ok: true, token: 'self-tok' }));
    vi.stubGlobal('fetch', fetchMock);
    mocks.show.mockResolvedValue('allFolders:1234');

    await expect(service.login()).resolves.toBe(true);

    const [checkUrl] = fetchMock.mock.calls[0] as [string];
    expect(checkUrl).toBe(`${BASE}/api/yandex-self/auth/check`);

    const [authUrl, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(authUrl).toBe(`${BASE}/api/yandex-self/auth`);
    expect(JSON.parse(String(init.body))).toEqual({ ctx: 'allFolders', password: '1234' });
    expect(loadSelfToken()).toBe('self-tok');
  });

  it('login при ошибке пароля пробрасывает сообщение и токен не пишет', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(401, { error: 'Unauthorized' }))
      .mockResolvedValueOnce(jsonResponse(401, { error: 'Неверный пароль' }));
    vi.stubGlobal('fetch', fetchMock);
    mocks.show.mockResolvedValue('common:wrong');

    await expect(service.login()).rejects.toThrow('Неверный пароль');
    expect(loadSelfToken()).toBeNull();
  });

  it('getAuthHeaders отдаёт сохранённый токен заголовком', () => {
    expect(service.getAuthHeaders()).toEqual({});

    saveSelfToken('self-tok');
    expect(service.getAuthHeaders()).toEqual({ 'X-Self-Token': 'self-tok' });
  });

  it('buildDownloadUrl ведёт на сервер и передаёт токен в query', () => {
    saveSelfToken('self-tok');

    const url = new URL(service.buildDownloadUrl('/logii/s1/a.mp3'));
    expect(url.origin).toBe(BASE);
    expect(url.pathname).toBe('/api/yandex-self/download');
    expect(url.searchParams.get('path')).toBe('logii/s1/a.mp3');
    expect(url.searchParams.get('token')).toBe('self-tok');
  });

  it('logout отправляет токен и забывает его', async () => {
    saveSelfToken('self-tok');
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { ok: true }));
    vi.stubGlobal('fetch', fetchMock);

    await service.logout();

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${BASE}/api/yandex-self/logout`);
    expect((init.headers as Record<string, string>)['X-Self-Token']).toBe('self-tok');
    expect(loadSelfToken()).toBeNull();
  });
});
