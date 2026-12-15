// src/components/molecules/pluginCardAction.ts

import type { IconName } from '@/components/icons';

/**
 * Действие карточки плагина: на десктопе кнопка с текстом,
 * на мобиле компактная иконка.
 */
export interface PluginCardAction {
  /** Идентификатор для тестов (data-testid). */
  testid: string;
  /** Подпись кнопки и aria-label для иконки. */
  label: string;
  icon: IconName;
  /** Дополнительные классы иконки (например, анимация спиннера). */
  iconClass?: string;
  /** Главное действие карточки (акцентная кнопка). */
  primary?: boolean;
  disabled: boolean;
  run: () => void;
}
