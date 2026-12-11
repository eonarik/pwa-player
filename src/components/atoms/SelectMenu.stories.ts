import type { Meta, StoryObj } from '@storybook/vue3';
import { ref } from 'vue';
import SelectMenu from './SelectMenu.vue';

const options = [
  { value: 'local', label: 'Локальная папка' },
  { value: 'disk', label: 'Яндекс.Диск' },
  { value: 'logii', label: 'Логии' },
];

const meta: Meta<typeof SelectMenu> = {
  component: SelectMenu,
  tags: ['autodocs'],
  args: { modelValue: 'local', options, disabled: false },
};

export default meta;

type Story = StoryObj<typeof SelectMenu>;

export const Default: Story = {
  render: (args) => ({
    components: { SelectMenu },
    setup: () => ({ args, value: ref(args.modelValue) }),
    template: '<SelectMenu v-model="value" :options="args.options" :disabled="args.disabled" />',
  }),
};

export const Disabled: Story = {
  render: (args) => ({
    components: { SelectMenu },
    setup: () => ({ args, value: ref('local') }),
    template: '<SelectMenu v-model="value" :options="args.options" :disabled="args.disabled" />',
  }),
  args: { disabled: true },
};

export const Empty: Story = {
  render: (args) => ({
    components: { SelectMenu },
    setup: () => ({ args, value: ref('') }),
    template: '<SelectMenu v-model="value" :options="args.options" placeholder="Ничего не выбрано" />',
  }),
};
