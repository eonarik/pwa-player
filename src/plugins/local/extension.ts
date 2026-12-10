// src/plugins/local/extension.ts

import type { PluginExtension } from '../types';

export default {
  homeCard: () => import('./LocalPluginCard.vue'),
} satisfies PluginExtension;
