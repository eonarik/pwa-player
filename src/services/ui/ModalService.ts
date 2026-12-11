// src/services/ui/ModalService.ts

import { computed, shallowRef } from 'vue';
import type { ModalOptions } from '@/plugins/types';

/** Открытая модалка в стеке. */
export interface ActiveModal {
  id: string;
  options: ModalOptions;
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
}

/**
 * Стек модалок: `show` кладёт слой поверх существующих, `confirm`/`cancel`
 * закрывают верхний. Нужно, чтобы выбор папки открывался из модалки
 * скачивания: раньше вторая модалка молча отклонялась.
 */
class ModalService {
  private static instance: ModalService | null = null;

  /** Реактивное состояние — ModalHost подписывается */
  readonly stack = shallowRef<ActiveModal[]>([]);

  /** Верхняя модалка; null — стек пуст. */
  readonly active = computed<ActiveModal | null>(() => this.stack.value[this.stack.value.length - 1] ?? null);

  static getInstance(): ModalService {
    if (!ModalService.instance) {
      ModalService.instance = new ModalService();
    }
    return ModalService.instance;
  }

  /**
   * Показать модалку поверх текущих. Возвращает промис, который разрешится,
   * когда пользователь подтвердит или отменит.
   */
  show<T>(options: ModalOptions): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.stack.value = [
        ...this.stack.value,
        {
          id: crypto.randomUUID(),
          options,
          resolve: resolve as (value: unknown) => void,
          reject,
        },
      ];
    });
  }

  /** Пользователь подтвердил верхнюю модалку (значение зависит от типа) */
  confirm(value?: unknown): void {
    const modal = this.pop();
    if (!modal) return;
    modal.resolve(value);
  }

  /** Пользователь отменил верхнюю модалку */
  cancel(): void {
    const modal = this.pop();
    if (!modal) return;
    modal.resolve(null);
  }

  /** Закрыть верхнюю модалку с ошибкой */
  error(reason: unknown): void {
    const modal = this.pop();
    if (!modal) return;
    modal.reject(reason);
  }

  private pop(): ActiveModal | null {
    const stack = this.stack.value;
    const top = stack[stack.length - 1];
    if (!top) return null;
    this.stack.value = stack.slice(0, -1);
    return top;
  }
}

export const modalService = ModalService.getInstance();
