// server/src/core/middleware/bearerToken.spec.js

import { describe, it, expect } from 'vitest';
import { bearerToken } from './bearerToken.js';

function run(headers, user) {
  const req = { headers, user };
  bearerToken(req, {}, () => {});
  return req.user;
}

describe('bearerToken', () => {
  it('подставляет токен из заголовка', () => {
    expect(run({ authorization: 'Bearer tok' }, undefined)).toEqual({
      accessToken: 'tok',
      expiresAt: null,
    });
  });

  it('не трогает запрос с cookie-сессией', () => {
    const sessionUser = { accessToken: 'from-session' };

    expect(run({ authorization: 'Bearer tok' }, sessionUser)).toBe(sessionUser);
  });

  it('игнорирует чужую схему авторизации', () => {
    expect(run({ authorization: 'OAuth tok' }, undefined)).toBeUndefined();
    expect(run({ authorization: 'Bearer' }, undefined)).toBeUndefined();
    expect(run({}, undefined)).toBeUndefined();
  });

  it('схему не учитывает регистр', () => {
    expect(run({ authorization: 'bearer tok' }, undefined)?.accessToken).toBe('tok');
  });
});