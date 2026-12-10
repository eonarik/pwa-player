// src/utils/concurrency.spec.ts

import { describe, expect, it } from 'vitest';
import { mapWithConcurrency } from './concurrency';

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe('mapWithConcurrency', () => {
  it('сохраняет порядок результатов', async () => {
    const result = await mapWithConcurrency([3, 1, 2], 2, async (n) => n * 10);

    expect(result).toEqual([30, 10, 20]);
  });

  it('не превышает лимит параллельных вызовов', async () => {
    let active = 0;
    let maxActive = 0;
    const gates = [deferred(), deferred(), deferred(), deferred()];

    const pending = mapWithConcurrency([0, 1, 2, 3], 2, async (n) => {
      active++;
      maxActive = Math.max(maxActive, active);
      await gates[n]!.promise;
      active--;
      return n;
    });

    expect(maxActive).toBe(2);
    gates.forEach((g) => g.resolve());

    await expect(pending).resolves.toEqual([0, 1, 2, 3]);
    expect(maxActive).toBe(2);
  });

  it('shouldStop прекращает брать новые элементы', async () => {
    const calls: number[] = [];

    const result = await mapWithConcurrency(
      [0, 1, 2, 3],
      1,
      async (n) => {
        calls.push(n);
        return n;
      },
      { shouldStop: () => calls.length >= 2 },
    );

    expect(calls).toEqual([0, 1]);
    expect(result.slice(0, 2)).toEqual([0, 1]);
  });

  it('пустой вход даёт пустой массив', async () => {
    await expect(mapWithConcurrency([], 3, async (n: number) => n)).resolves.toEqual([]);
  });
});
