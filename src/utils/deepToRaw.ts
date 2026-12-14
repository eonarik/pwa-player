// src/utils/deepToRaw.ts

import { toRaw } from 'vue';

/** Непрозрачный хост-объект: передаём в structuredClone как есть. */
function isHostObject(value: object): boolean {
  if (value instanceof Blob) return true;
  const globals = globalThis as {
    FileSystemFileHandle?: abstract new (...args: unknown[]) => unknown;
    FileSystemDirectoryHandle?: abstract new (...args: unknown[]) => unknown;
  };
  if (typeof globals.FileSystemFileHandle === 'function' && value instanceof globals.FileSystemFileHandle) {
    return true;
  }
  return (
    typeof globals.FileSystemDirectoryHandle === 'function' &&
    value instanceof globals.FileSystemDirectoryHandle
  );
}

/**
 * Глубокое снятие Vue Proxy (нужно для structuredClone / idb-keyval).
 *
 * Blob и файловые хендлы (token в LocalFileRef/LocalDirRef) оставляем как есть:
 * их нельзя JSON.stringify, но можно structuredClone (idb-keyval это умеет).
 *
 * Date - оставляем как есть.
 */
export function deepToRaw<T>(obj: T): T {
  if (obj === null || typeof obj !== 'object') return obj;
  if (obj instanceof Date) return obj;
  if (Array.isArray(obj)) return obj.map(deepToRaw) as unknown as T;
  if (typeof window !== 'undefined' && isHostObject(obj)) {
    return obj;
  }

  const raw = toRaw(obj);
  const result: Record<string, unknown> = {};
  for (const key in raw) {
    result[key] = deepToRaw((raw as Record<string, unknown>)[key]);
  }
  return result as T;
}
