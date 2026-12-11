// src/components/molecules/modalHost.ts

import type { InjectionKey } from 'vue';

/**
 * true - модалку отрендерил ModalHost: затемнение и позиционирование
 * принадлежат хосту, и ModalLayout рисует только карточку. Иначе на стеке
 * модалок получался бы оверлей поверх оверлея.
 */
export const MODAL_HOSTED_KEY: InjectionKey<boolean> = Symbol('modal-hosted');
