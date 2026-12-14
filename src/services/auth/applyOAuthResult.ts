// src/services/auth/applyOAuthResult.ts

import { connectPlugin } from '@/services/plugins/connectPlugin';
import { setPluginDisconnected } from '@/plugins/registry';
import { logger } from '@/utils/logger';
import { authService } from './AuthService';
import { saveOAuthToken } from './oauthTokenStore';
import type { OAuthDeeplink } from './deepLinkAuth';

/**
 * Применяет результат входа, пришедшего диплинком.
 *
 * Провайдера различает путь диплинка (`oauth/<provider>/callback`), поэтому
 * перебор плагинов не нужен. Ядро не знает, как плагин хранит флаги
 * подключения: он сохраняет токен и просит плагин подключиться.
 *
 * Отказ (`code === null`) не считается подключением: плагин остаётся
 * отключённым и покажет причину при следующей попытке.
 */
export async function applyOAuthResult(result: OAuthDeeplink): Promise<boolean> {
  if (!result.code) return false;

  const exchanged = await authService.exchangeCode(result.code);
  if (!exchanged) return false;

  saveOAuthToken({
    provider: result.provider,
    accessToken: exchanged.accessToken,
    expiresAt: exchanged.expiresAt,
  });

  try {
    const connected = await connectPlugin(result.provider, { loadAfter: true });
    if (!connected) {
      logger.warn(`[auth] connect after oauth was not completed for "${result.provider}"`);
      return false;
    }
  } catch (err) {
    logger.warn(`[auth] connect after oauth failed for "${result.provider}"`, err);
    return false;
  }

  // Плагин пишет флаг подключения в своё хранилище, а ядро держит собственный
  // кэш статусов. Сброс флага даёт единый сигнал registryVersion, по которому
  // HomeView пересчитывает карточку: без него она осталась бы "отключена".
  setPluginDisconnected(result.provider, false);
  return true;
}
