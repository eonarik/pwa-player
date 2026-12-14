// src/services/auth/applyOAuthResult.spec.ts

import { beforeEach, describe, expect, it, vi } from 'vitest';

const exchangeCode = vi.hoisted(() => vi.fn());
const saveOAuthToken = vi.hoisted(() => vi.fn());
const connectPlugin = vi.hoisted(() => vi.fn());
const setPluginDisconnected = vi.hoisted(() => vi.fn());

vi.mock('./AuthService', () => ({ authService: { exchangeCode } }));
vi.mock('./oauthTokenStore', () => ({ saveOAuthToken }));
vi.mock('@/services/plugins/connectPlugin', () => ({ connectPlugin }));
vi.mock('@/plugins/registry', () => ({ setPluginDisconnected }));
vi.mock('@/utils/logger', () => ({ logger: { warn: vi.fn(), error: vi.fn() } }));

const { applyOAuthResult } = await import('./applyOAuthResult');

beforeEach(() => {
  vi.clearAllMocks();
  connectPlugin.mockResolvedValue(true);
});

describe('applyOAuthResult', () => {
  it('обменивает код, сохраняет токен и подключает плагин провайдера', async () => {
    exchangeCode.mockResolvedValue({ accessToken: 'tok', expiresAt: null });

    const ok = await applyOAuthResult({ provider: 'yandex', code: 'abc' });

    expect(ok).toBe(true);
    expect(exchangeCode).toHaveBeenCalledWith('abc');
    expect(saveOAuthToken).toHaveBeenCalledWith(
      expect.objectContaining({ provider: 'yandex', accessToken: 'tok' }),
    );
    expect(connectPlugin).toHaveBeenCalledWith('yandex', { loadAfter: true });
    // Сброс флага в ядре будит подписчиков registryVersion (карточка HomeView).
    expect(setPluginDisconnected).toHaveBeenCalledWith('yandex', false);
  });

  it('не подключает плагин при отказе входа', async () => {
    const ok = await applyOAuthResult({ provider: 'yandex', code: null });

    expect(ok).toBe(false);
    expect(exchangeCode).not.toHaveBeenCalled();
    expect(connectPlugin).not.toHaveBeenCalled();
    expect(setPluginDisconnected).not.toHaveBeenCalled();
  });

  it('не сохраняет токен, если сервер отказал в обмене', async () => {
    exchangeCode.mockResolvedValue(null);

    const ok = await applyOAuthResult({ provider: 'yandex', code: 'abc' });

    expect(ok).toBe(false);
    expect(saveOAuthToken).not.toHaveBeenCalled();
    expect(connectPlugin).not.toHaveBeenCalled();
  });

  it('не помечает плагин подключённым, если connect не завершился', async () => {
    exchangeCode.mockResolvedValue({ accessToken: 'tok', expiresAt: null });
    connectPlugin.mockResolvedValue(false);

    const ok = await applyOAuthResult({ provider: 'yandex', code: 'abc' });

    expect(ok).toBe(false);
    expect(setPluginDisconnected).not.toHaveBeenCalled();
  });

  it('сохраняет токен, но сообщает о сбое подключения', async () => {
    exchangeCode.mockResolvedValue({ accessToken: 'tok', expiresAt: null });
    connectPlugin.mockRejectedValue(new Error('boom'));

    const ok = await applyOAuthResult({ provider: 'yandex', code: 'abc' });

    expect(ok).toBe(false);
    expect(saveOAuthToken).toHaveBeenCalled();
    expect(setPluginDisconnected).not.toHaveBeenCalled();
  });
});