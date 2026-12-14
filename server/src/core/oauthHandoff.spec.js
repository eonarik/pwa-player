// server/src/core/oauthHandoff.spec.js

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createHandoff, consumeHandoff, clearHandoffs } from './oauthHandoff.js';

describe('oauthHandoff', () => {
  beforeEach(() => {
    clearHandoffs();
    vi.useRealTimers();
  });

  it('отдаёт те же данные, что были переданы', () => {
    const user = { accessToken: 'a', refreshToken: 'r', expiresAt: 123 };
    const { code } = createHandoff(user);

    expect(consumeHandoff(code)).toMatchObject(user);
  });

  it('гасит код после первого использования', () => {
    const { code } = createHandoff({ accessToken: 'a' });

    expect(consumeHandoff(code)).not.toBeNull();
    expect(consumeHandoff(code)).toBeNull();
  });

  it('не отдаёт данные по чужому коду', () => {
    createHandoff({ accessToken: 'a' });

    expect(consumeHandoff('no-such-code')).toBeNull();
    expect(consumeHandoff(undefined)).toBeNull();
  });

  it('отказывает просроченному коду', () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const { code } = createHandoff({ accessToken: 'a' });

    vi.setSystemTime(61_000);

    expect(consumeHandoff(code)).toBeNull();
  });
});