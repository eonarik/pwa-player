<!-- src/components/ui/ModalHost.vue -->
<!--
  Хост модалок. Затемнение ровно одно на весь стек modalService: слои
  модалок рендерятся внутри него, а ModalLayout в hosted-режиме рисует
  только карточку. Confirm/cancel закрывают верхний слой.
-->

<script setup lang="ts">
import { computed, nextTick, provide, ref, watch } from 'vue';
import { modalService, type ActiveModal } from '@/services/ui/ModalService';
import { MODAL_HOSTED_KEY } from '@/components/molecules/modalHost';
import Input from '@/components/atoms/Input.vue';
import Button from '@/components/atoms/Button.vue';

provide(MODAL_HOSTED_KEY, true);

const stack = modalService.stack;
const isOpen = computed(() => stack.value.length > 0);
const topIndex = computed(() => stack.value.length - 1);

/** Значения input-модалок по id слоя, чтобы нижняя не теряла ввод. */
const inputValues = ref<Record<string, string>>({});
const inputRefs = new Map<string, InstanceType<typeof Input>>();

function setInputRef(id: string, el: unknown): void {
  if (el) {
    inputRefs.set(id, el as InstanceType<typeof Input>);
    return;
  }
  inputRefs.delete(id);
}

watch(
  () => modalService.active.value?.id,
  async (id) => {
    if (!id) return;
    inputValues.value[id] = '';

    const top = modalService.active.value;
    if (top && top.options.type !== 'custom') {
      await nextTick();
      inputRefs.get(id)?.focus();
    }
  },
);

function onConfirm(modal: ActiveModal) {
  const opts = modal.options;

  if (opts.type === 'input') {
    modalService.confirm(inputValues.value[modal.id] ?? '');
  } else if (opts.type === 'confirm' || opts.type === 'custom') {
    modalService.confirm(true);
  }
}

function onCancel() {
  modalService.cancel();
}

/** Клик по затемнению слоя закрывает только эту (верхнюю) модалку. */
function onLayerClick(modal: ActiveModal) {
  if (modal.options.disableBackdropClose) return;
  onCancel();
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    onCancel();
  }
}
</script>

<template>
  <Teleport to="body">
    <!-- единственный оверлей на весь стек -->
    <div v-if="isOpen" class="fixed inset-0 z-[150] bg-bg/70" data-testid="modal-backdrop" @keydown="onKeydown">
      <div
        v-for="(modal, index) in stack"
        :key="modal.id"
        class="absolute inset-0 flex items-center justify-center px-4 py-6"
        :class="index === topIndex ? '' : 'pointer-events-none opacity-40'"
        :style="{ zIndex: index + 1 }"
        @click.self="onLayerClick(modal)"
      >
        <component
          :is="modal.options.component"
          v-if="modal.options.type === 'custom' && modal.options.component"
          v-bind="modal.options.props"
          @close="onCancel"
          @cancel="onCancel"
          @confirm="onConfirm(modal)"
        />

        <form
          v-else
          class="w-full max-w-sm rounded-card bg-bg-elevated p-5 shadow-xl"
          @submit.prevent="onConfirm(modal)"
        >
          <div class="mb-1 flex items-start justify-between gap-4">
            <h2 class="text-lg font-medium text-fg">
              {{ modal.options.title }}
            </h2>
          </div>

          <p v-if="modal.options.message" class="mb-4 text-sm text-fg-muted">
            {{ modal.options.message }}
          </p>

          <Input
            v-if="modal.options.type === 'input'"
            :ref="(el) => setInputRef(modal.id, el)"
            v-model="inputValues[modal.id] as string"
            :type="modal.options.inputType === 'password' ? 'password' : 'text'"
            :placeholder="modal.options.inputPlaceholder ?? ''"
          />

          <div class="mt-4 flex items-center justify-end gap-2">
            <Button
              v-if="modal.options.cancelLabel !== undefined || modal.options.type !== 'confirm'"
              variant="ghost"
              data-testid="modal-cancel"
              @click="onCancel"
            >
              {{ modal.options.cancelLabel ?? 'Отмена' }}
            </Button>

            <Button type="submit" variant="primary" data-testid="modal-confirm">
              {{ modal.options.confirmLabel ?? 'OK' }}
            </Button>
          </div>
        </form>
      </div>
    </div>
  </Teleport>
</template>
