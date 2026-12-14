// src/plugins/yandexDisk/YandexDiskService.auth.spec.ts

import { beforeEach, describe, expect, it, vi } from 'vitest';

let native = true;
let token: { provider: string; accessToken: string; expiresAt: number | null } | null = null;

vi.mock('@/services/platform', () => ({ isNativePlatform: () => native }));
vi.mock('@/services/auth/oauthTokenStore', () => ({ loadOAuthToken: () => token }));

const { YandexDiskService } = await import('./YandexDiskService');

const service = YandexDiskService.getInstance();

beforeEach(() => {
  native = true;
  token = null;
});

describe('YandexDiskService.getAuthHeaders', () => {
  it('в APK отдаёт сохранённый токен заголовком', () => {
    token = { provider: 'yandex', accessToken: 'tok', expiresAt: null };

    expect(service.getAuthHeaders()).toEqual({ Authorization: 'Bearer tok' });
  });

  it('в APK без токена заголовков нет', () => {
    expect(service.getAuthHeaders()).toEqual({});
  });

  it('вне APK работает cookie-сессия и заголовки не нужны', () => {
    native = false;
    token = { provider: 'yandex', accessToken: 'tok', expiresAt: null };

    expect(service.getAuthHeaders()).toEqual({});
  });
});