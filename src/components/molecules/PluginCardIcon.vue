<!-- src/components/molecules/PluginCardIcon.vue -->

<script setup lang="ts">
import Icon from '@/components/atoms/Icon.vue';

defineProps<{
  icon: string;
  name: string;
  isOpening: boolean;
}>();
</script>

<template>
  <div
    class="relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-btn bg-hover-bg text-2xl"
  >
    <img
      v-if="icon.startsWith('/') || icon.startsWith('http')"
      :src="icon"
      :alt="name"
      class="h-full w-full object-cover"
    />
    <span v-else>{{ icon }}</span>

    <div v-if="isOpening" class="absolute inset-0 flex items-center justify-center bg-bg/70 backdrop-blur-sm">
      <Icon name="spinner" w="w-5" h="h-5" class="animate-spin text-fg" />
    </div>
  </div>
</template>

