import { describe, it, expect, vi, beforeEach } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import DownloadDestinationPicker from '@/components/download/DownloadDestinationPicker.vue';
import { useLibraryStore } from '@/stores/library';
import { downloadSpaceService } from '@/services/download/DownloadSpaceService';
import { modalService } from '@/services/ui/ModalService';
import { newFolderId } from '@/types/ids';
import type { FolderRef } from '@/types/folder';
import type { DownloadTargetSetting } from '@/stores/uiSettings/schema';

const { registryMock } = vi.hoisted(() => ({
  registryMock: { uploadPlugins: [] as Array<{ id: string; name: string }> },
}));

vi.mock('@/plugins/registry', async (importOriginal) => {
  const original = (await importOriginal()) as object;
  return {
    ...original,
    getPlugins: () => [],
    getUploadCapablePlugins: vi.fn(async () => registryMock.uploadPlugins),
  };
});

vi.mock('@/services/download/DownloadSpaceService', async (importOriginal) => {
  const original = (await importOriginal()) as object;
  return {
    ...original,
    downloadSpaceService: {
      ...(original as Record<string, unknown>).downloadSpaceService as object,
      needsPermission: { value: false },
      hasSpace: { value: false },
      spaceName: { value: null },
      pickSpace: vi.fn().mockResolvedValue({}),
      requestAccess: vi.fn().mockResolvedValue('granted'),
    },
  };
});

vi.mock('@/services/ui/ModalService', async (importOriginal) => {
  const original = (await importOriginal()) as object;
  return {
    ...original,
    modalService: {
      ...(original as Record<string, unknown>).modalService as object,
      show: vi.fn(),
    },
  };
});

/** Атом заменён заглушкой: опции кликаются напрямую (выпадающий список в Teleport). */
const SelectMenuStub = {
  props: {
    modelValue: { type: String, default: '' },
    options: { type: Array, default: () => [] as Array<{ value: string; label: string }> },
  },
  emits: ['update:modelValue'],
  template: `
    <div data-testid="stub-select-menu">
      <button
        v-for="opt in options"
        :key="opt.value"
        :data-testid="'stub-select-option-' + opt.value"
        @click="$emit('update:modelValue', opt.value)"
      >
        {{ opt.label }}
      </button>
    </div>
  `,
};

describe('DownloadDestinationPicker', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setActivePinia(createPinia());
    registryMock.uploadPlugins = [];
  });

  function mountComponent(model: DownloadTargetSetting) {
    return mount(DownloadDestinationPicker, {
      props: {
        modelValue: model,
        'onUpdate:modelValue': vi.fn(),
      },
      global: {
        stubs: {
          SelectMenu: SelectMenuStub,
          Icon: { template: '<span />' },
        },
      },
    });
  }

  function addCloudRoot(pluginId: string): FolderRef {
    const library = useLibraryStore();
    const root: FolderRef = {
      id: newFolderId(),
      pluginId,
      name: 'Root',
      parentId: null,
      urlPath: '/Root',
      trackIds: [],
      scanState: 'scanned',
      scanStateUpdatedAt: 0,
    };
    library.folders = { ...library.folders, [root.id]: root };
    return root;
  }

  it('единственный вариант показывает текстом без селекта', async () => {
    const wrapper = mountComponent({ pluginId: null, folderId: null });
    await flushPromises();

    expect(wrapper.find('[data-testid="download-destination-provider-label"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="stub-select-menu"]').exists()).toBe(false);
  });

  it('при доступном cloud плагине показывает селект со списком', async () => {
    registryMock.uploadPlugins = [{ id: 'cloud-a', name: 'Cloud A' }];

    const wrapper = mountComponent({ pluginId: null, folderId: null });
    await flushPromises();

    expect(wrapper.find('[data-testid="download-destination-provider-label"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="stub-select-option-local"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="stub-select-option-cloud-a"]').exists()).toBe(true);
  });

  it('выбор cloud плагина назначает корневую папку и не меняет кнопку', async () => {
    registryMock.uploadPlugins = [{ id: 'cloud-a', name: 'Cloud A' }];
    const root = addCloudRoot('cloud-a');

    const wrapper = mountComponent({ pluginId: null, folderId: null });
    await flushPromises();

    const button = wrapper.get('[data-testid="download-destination-choose"]');
    const buttonLabel = button.text();

    await wrapper.get('[data-testid="stub-select-option-cloud-a"]').trigger('click');

    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([{ pluginId: 'cloud-a', folderId: root.id }]);
    expect(button.text()).toBe(buttonLabel);
  });

  it('старое cloud-назначение без папки получает корень', async () => {
    registryMock.uploadPlugins = [{ id: 'cloud-a', name: 'Cloud A' }];
    const root = addCloudRoot('cloud-a');

    const wrapper = mountComponent({ pluginId: 'cloud-a', folderId: null });
    await flushPromises();

    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([{ pluginId: 'cloud-a', folderId: root.id }]);
  });

  it('выбор local без выбранной папки сразу открывает выбор папки', async () => {
    registryMock.uploadPlugins = [{ id: 'cloud-a', name: 'Cloud A' }];

    const wrapper = mountComponent({ pluginId: 'cloud-a', folderId: null });
    await flushPromises();

    await wrapper.get('[data-testid="stub-select-option-local"]').trigger('click');

    expect(downloadSpaceService.pickSpace).toHaveBeenCalledTimes(1);
  });

  it('выбор local с уже выбранной папкой не открывает выбор папки', async () => {
    registryMock.uploadPlugins = [{ id: 'cloud-a', name: 'Cloud A' }];
    downloadSpaceService.hasSpace.value = true;

    const wrapper = mountComponent({ pluginId: 'cloud-a', folderId: null });
    await flushPromises();

    await wrapper.get('[data-testid="stub-select-option-local"]').trigger('click');

    expect(downloadSpaceService.pickSpace).not.toHaveBeenCalled();

    downloadSpaceService.hasSpace.value = false;
  });

  it('для cloud кнопка открывает дерево папок плагина', async () => {
    registryMock.uploadPlugins = [{ id: 'cloud-a', name: 'Cloud A' }];
    const root = addCloudRoot('cloud-a');
    (modalService.show as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(root);

    const wrapper = mountComponent({ pluginId: 'cloud-a', folderId: root.id });
    await flushPromises();

    await wrapper.get('[data-testid="download-destination-choose"]').trigger('click');
    await flushPromises();

    expect(modalService.show).toHaveBeenCalledTimes(1);
  });
});
