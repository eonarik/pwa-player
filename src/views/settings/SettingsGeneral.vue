<!-- src/views/settings/SettingsGeneral.vue -->

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { storeToRefs } from 'pinia';
import { useUiSettingsStore } from '@/stores/uiSettings';
import type { DownloadTargetSetting } from '@/stores/uiSettings/schema';
import { themeService, type ThemeId } from '@/services/ui/ThemeService';
import SectionTitle from '@/components/molecules/SectionTitle.vue';
import Select from '@/components/atoms/Select.vue';
import Input from '@/components/atoms/Input.vue';
import Checkbox from '@/components/atoms/Checkbox.vue';
import MetadataProvidersList from './MetadataProvidersList.vue';
import SourcePriorityList from './SourcePriorityList.vue';
import DownloadDestinationPicker from '@/components/download/DownloadDestinationPicker.vue';

const uiSettings = useUiSettingsStore();
const {
  showSource,
  metadataThreshold,
  searchThreshold,
  playlistMatchThreshold,
  autoFetchMetadata,
  autoDownloadTracks,
  downloadTarget,
} = storeToRefs(uiSettings);

const downloadTargetModel = computed<DownloadTargetSetting>({
  get() {
    return downloadTarget.value;
  },
  set(value: DownloadTargetSetting) {
    uiSettings.setDownloadTarget(value);
  },
});

const localSearchThreshold = ref(String(searchThreshold.value));
const localMetadataThreshold = ref(String(metadataThreshold.value));
const localPlaylistThreshold = ref(String(playlistMatchThreshold.value));

watch(searchThreshold, (val) => {
  localSearchThreshold.value = String(val);
});
watch(metadataThreshold, (val) => {
  localMetadataThreshold.value = String(val);
});
watch(playlistMatchThreshold, (val) => {
  localPlaylistThreshold.value = String(val);
});

function commitSearch() {
  const v = Number(localSearchThreshold.value);
  if (!Number.isFinite(v) || v < 0 || v > 1) {
    localSearchThreshold.value = String(searchThreshold.value);
    return;
  }
  uiSettings.setSearchThreshold(v);
}

function commitMetadata() {
  const v = Number(localMetadataThreshold.value);
  if (!Number.isFinite(v) || v < 0 || v > 1) {
    localMetadataThreshold.value = String(metadataThreshold.value);
    return;
  }
  uiSettings.setMetadataThreshold(v);
}

function commitPlaylist() {
  const v = Number(localPlaylistThreshold.value);
  if (!Number.isFinite(v) || v < 0 || v > 1) {
    localPlaylistThreshold.value = String(playlistMatchThreshold.value);
    return;
  }
  uiSettings.setPlaylistMatchThreshold(v);
}

// --- Тема оформления -------------------------------------------------

const themeOptions = computed(() => themeService.available.map((t) => ({ value: t.id, label: t.label })));
const currentTheme = computed({
  get: () => themeService.current.value,
  set: (val: string) => themeService.apply(val as ThemeId),
});
</script>

<template>
  <div class="flex flex-col gap-6">
    <section>
      <SectionTitle text="Тема оформления" />
      <div class="flex items-center justify-between gap-4 bg-card-bg px-4 py-3">
        <div class="min-w-0">
          <p class="text-sm text-fg">Цветовая схема</p>
          <p class="text-xs text-fg-muted">Тёмная, ретро-радио или киберпанк</p>
        </div>
        <Select v-model="currentTheme" :options="themeOptions" />
      </div>
    </section>

    <section>
      <SectionTitle text="Поиск" />
      <div class="flex items-center justify-between gap-4 bg-card-bg px-4 py-3">
        <div class="min-w-0">
          <p class="text-sm text-fg">Порог совпадения</p>
          <p class="text-xs text-fg-muted">Чем выше, тем строже поиск</p>
        </div>
        <div class="shrink-0 w-20">
          <Input
            v-model="localSearchThreshold"
            type="number"
            class="text-right"
            @blur="commitSearch"
            @keydown.enter="commitSearch"
          />
        </div>
      </div>
    </section>

    <section>
      <SectionTitle text="Метаданные" />

      <div class="bg-card-bg px-4 py-3 mt-2 mb-2">
        <Checkbox
          v-model="autoFetchMetadata"
          label="Автопоиск при воспроизведении"
          description="Искать обложку и теги в фоне при старте трека"
        />
      </div>

      <MetadataProvidersList />

      <div class="flex items-center justify-between gap-4 bg-card-bg px-4 py-3 mt-2">
        <div class="min-w-0">
          <p class="text-sm text-fg">Порог совпадения</p>
          <p class="text-xs text-fg-muted">Ниже порога — трек в «Проблемные»</p>
        </div>
        <div class="shrink-0 w-20">
          <Input
            v-model="localMetadataThreshold"
            type="number"
            class="text-right"
            @blur="commitMetadata"
            @keydown.enter="commitMetadata"
          />
        </div>
      </div>
    </section>

    <section>
      <SectionTitle text="Источники воспроизведения" />
      <SourcePriorityList />
    </section>

    <section>
      <SectionTitle text="Импорт плейлистов" />
      <div class="flex items-center justify-between gap-4 bg-card-bg px-4 py-3">
        <div class="min-w-0">
          <p class="text-sm text-fg">Порог совпадения</p>
          <p class="text-xs text-fg-muted">Насколько строго искать треки при импорте</p>
        </div>
        <div class="shrink-0 w-20">
          <Input
            v-model="localPlaylistThreshold"
            type="number"
            class="text-right"
            @blur="commitPlaylist"
            @keydown.enter="commitPlaylist"
          />
        </div>
      </div>
    </section>

    <section>
      <SectionTitle text="Отображение" />
      <div class="bg-card-bg px-4 py-3">
        <Checkbox v-model="showSource" label="Показывать источник трека" />
      </div>
    </section>

    <section>
      <SectionTitle text="Скачивание" />

      <div class="bg-card-bg px-4 py-3 mb-2">
        <Checkbox
          v-model="autoDownloadTracks"
          label="Автоскачивание при воспроизведении"
          description="Автоматически переносить трек в папку назначения при запуске"
        />
      </div>

      <p class="text-xs text-fg-muted px-1 mb-2">
        Куда скачивать треки. Этот же выбор используется для ручного скачивания и пакетных операций.
      </p>

      <div class="rounded-btn bg-card-bg px-4 py-3 mb-2">
        <div class="max-w-[50%]">
          <DownloadDestinationPicker v-model="downloadTargetModel" />
        </div>
      </div>
    </section>
  </div>
</template>
