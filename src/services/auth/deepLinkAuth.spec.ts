// src/services/auth/deepLinkAuth.spec.ts

import { describe, expect, it } from 'vitest';
import { oauthDeeplinkUri, parseOAuthDeeplink } from './deepLinkAuth';

describe('parseOAuthDeeplink', () => {
  it('достает провайдера и код из диплинка возврата', () => {
    const result = parseOAuthDeeplink('ru.cuei.player://oauth/yandex/callback?code=abc');

    expect(result).toEqual({ provider: 'yandex', code: 'abc' });
  });

  it('отказ приходит без кода', () => {
    expect(parseOAuthDeeplink('ru.cuei.player://oauth/yandex/callback?auth=failed')).toEqual({
      provider: 'yandex',
      code: null,
    });
  });

  it('отбрасывает чужую схему и чужой хост', () => {
    expect(parseOAuthDeeplink('https://oauth/yandex/callback?code=abc')).toBeNull();
    expect(parseOAuthDeeplink('ru.cuei.player://other/yandex/callback?code=abc')).toBeNull();
  });

  it('отбрасывает чужой путь и мусорный url', () => {
    expect(parseOAuthDeeplink('ru.cuei.player://oauth/yandex')).toBeNull();
    expect(parseOAuthDeeplink('ru.cuei.player://oauth/yandex/callback/extra?code=abc')).toBeNull();
    expect(parseOAuthDeeplink('не url')).toBeNull();
  });

  it('собирает адрес возврата и разбирает его обратно', () => {
    const uri = oauthDeeplinkUri('yandex');

    expect(parseOAuthDeeplink(`${uri}?code=abc`)).toEqual({ provider: 'yandex', code: 'abc' });
  });
});

describe('oauthDeeplinkUri', () => {
  it('строит адрес возврата из пути провайдера', () => {
    expect(oauthDeeplinkUri('yandex')).toBe('ru.cuei.player://oauth/yandex/callback');
  });
});
