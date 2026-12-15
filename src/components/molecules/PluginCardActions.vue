<!-- src/components/molecules/PluginCardActions.vue -->

<script setup lang="ts">
import Button from '@/components/atoms/Button.vue';
import IconButton from '@/components/atoms/IconButton.vue';
import type { PluginCardAction } from './pluginCardAction';
import { useMediaQuery } from '@/composables/useMediaQuery';

defineProps<{
  actions: PluginCardAction[];
}>();

const isMobile = useMediaQuery('(max-width: 768px)');
</script>

<template>
  <div class="flex shrink-0 items-center gap-2">
    <template v-for="action in actions" :key="action.testid">
      <IconButton
        v-if="isMobile"
        :icon="action.icon"
        :icon-class="action.iconClass"
        :variant="action.primary ? 'primary' : 'default'"
        :label="action.label"
        :disabled="action.disabled"
        :data-testid="action.testid"
        @click="action.run()"
      />
      <Button
        v-else
        :variant="action.primary ? 'primary' : 'secondary'"
        :disabled="action.disabled"
        :data-testid="action.testid"
        @click="action.run()"
      >
        {{ action.label }}
      </Button>
    </template>
  </div>
</template>
