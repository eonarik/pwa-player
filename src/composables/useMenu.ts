// src/composables/useMenu.ts

import { computed, onMounted, onUnmounted, ref, watch, type ComponentPublicInstance, type Ref } from 'vue';

interface MenuPosition {
  top: number;
  left: number;
  width: number | null;
  /** CSS bottom при открытии вверх; null - открытие вниз (тогда используется top). */
  bottom: number | null;
  /** Максимальная высота списка, чтобы он не выходил за вьюпорт. */
  maxHeight: number;
}

interface UseMenuOptions {
  width?: number;
  offset?: number;
  align?: 'right' | 'left';
  fullWidth?: boolean;
}

interface UseMenuReturn {
  isOpen: Ref<boolean>;
  triggerRef: Ref<HTMLElement | null>;
  setTriggerRef: (el: Element | ComponentPublicInstance | null) => void;
  position: Ref<MenuPosition>;
  /** Готовый стиль выпадающего списка: координаты + ограничение высоты. */
  dropdownStyle: Ref<Record<string, string | undefined>>;
  toggle: () => void;
  open: () => void;
  close: () => void;
}

const EDGE_MARGIN = 8;
const MENU_MAX_HEIGHT = 320;
const activeMenuId = ref<string | null>(null);

export function useMenu(options: UseMenuOptions = {}): UseMenuReturn {
  const { width = 256, offset = 4, align = 'right', fullWidth = false } = options;
  const menuId = `menu-${Math.random().toString(36).slice(2, 9)}`;

  const isOpen = ref(false);
  const triggerRef = ref<HTMLElement | null>(null);
  const position = ref<MenuPosition>({ top: 0, left: 0, width: null, bottom: null, maxHeight: MENU_MAX_HEIGHT });

  function setTriggerRef(el: Element | ComponentPublicInstance | null): void {
    if (!el) {
      triggerRef.value = null;
      return;
    }

    // Если это Vue-компонент, достаём его корневой DOM-элемент
    if (el instanceof HTMLElement) {
      triggerRef.value = el;
    } else if ('$el' in el && el.$el instanceof HTMLElement) {
      triggerRef.value = el.$el;
    } else {
      triggerRef.value = null;
    }
  }

  function computePosition(): void {
    const el = triggerRef.value;
    if (!el) return;

    const rect = el.getBoundingClientRect();
    const targetWidth = fullWidth ? rect.width : (width ?? 256);
    let left = align === 'right' ? rect.right - targetWidth : rect.left;
    const maxLeft = window.innerWidth - targetWidth - EDGE_MARGIN;
    left = Math.max(EDGE_MARGIN, Math.min(left, maxLeft));

    const viewportHeight = window.innerHeight;
    const availableBelow = viewportHeight - rect.bottom - offset - EDGE_MARGIN;
    const availableAbove = rect.top - offset - EDGE_MARGIN;

    // Вниз, если там хватает места; иначе вверх, если там свободнее.
    const openUp = availableBelow < MENU_MAX_HEIGHT && availableAbove > availableBelow;
    const space = Math.max(0, openUp ? availableAbove : availableBelow);

    position.value = {
      top: rect.bottom + offset,
      left,
      width: targetWidth,
      // Открытие вверх: привязываем нижний край списка к верхнему краю триггера,
      // иначе высота списка неизвестна и меню «уезжает» в середину экрана.
      bottom: openUp ? viewportHeight - rect.top + offset : null,
      maxHeight: Math.min(MENU_MAX_HEIGHT, space),
    };
  }

  const dropdownStyle = computed<Record<string, string | undefined>>(() => {
    const p = position.value;
    const style: Record<string, string | undefined> = {
      left: `${p.left}px`,
      width: p.width !== null ? `${p.width}px` : undefined,
      maxHeight: `${p.maxHeight}px`,
    };

    if (p.bottom !== null) {
      style.top = 'auto';
      style.bottom = `${p.bottom}px`;
    } else {
      style.top = `${p.top}px`;
    }

    return style;
  });

  function open(): void {
    activeMenuId.value = menuId;
    computePosition();
    isOpen.value = true;
  }

  function close(): void {
    isOpen.value = false;
    if (activeMenuId.value === menuId) {
      activeMenuId.value = null;
    }
  }

  function toggle(): void {
    if (isOpen.value) close();
    else open();
  }

  watch(activeMenuId, (id) => {
    if (id !== menuId && isOpen.value) {
      isOpen.value = false;
    }
  });

  function onDocClick(e: MouseEvent): void {
    if (!isOpen.value) return;
    const target = e.target as Node;
    if (triggerRef.value && triggerRef.value.contains(target)) return;
    close();
  }

  function onKeydown(e: KeyboardEvent): void {
    if (e.key === 'Escape' && isOpen.value) {
      close();
    }
  }

  function onWindowChange(): void {
    if (isOpen.value) computePosition();
  }

  onMounted(() => {
    document.addEventListener('click', onDocClick);
    document.addEventListener('keydown', onKeydown);
    window.addEventListener('resize', onWindowChange);
    window.addEventListener('scroll', onWindowChange, true);
  });

  onUnmounted(() => {
    document.removeEventListener('click', onDocClick);
    document.removeEventListener('keydown', onKeydown);
    window.removeEventListener('resize', onWindowChange);
    window.removeEventListener('scroll', onWindowChange, true);
    if (activeMenuId.value === menuId) {
      activeMenuId.value = null;
    }
  });

  return { isOpen, triggerRef, setTriggerRef, position, dropdownStyle, toggle, open, close };
}
