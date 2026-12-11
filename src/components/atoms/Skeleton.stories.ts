// src/components/atoms/Skeleton.stories.ts

import type { Meta, StoryObj } from '@storybook/vue3';
import Skeleton from './Skeleton.vue';

const meta: Meta<typeof Skeleton> = {
  component: Skeleton,
  tags: ['autodocs'],
  argTypes: {
    shape: { control: 'select', options: ['line', 'circle', 'rect'] },
    height: { control: 'text' },
    width: { control: 'text' },
  },
};

export default meta;

type Story = StoryObj<typeof Skeleton>;

export const Default: Story = {
  args: { shape: 'line', height: 'h-4', width: 'w-full' },
  render: (args) => ({
    components: { Skeleton },
    setup: () => ({ args }),
    template: '<Skeleton v-bind="args" />',
  }),
};

export const Shapes: Story = {
  render: () => ({
    components: { Skeleton },
    template: `
      <div class="flex flex-col gap-4">
        <div class="flex items-center gap-3">
          <Skeleton shape="circle" height="h-10" width="w-10" />
          <div class="flex-1 space-y-2">
            <Skeleton height="h-4" width="w-2/3" />
            <Skeleton height="h-3" width="w-1/3" />
          </div>
        </div>
        <div class="flex items-center gap-3">
          <Skeleton shape="rect" height="h-10" width="w-10" />
          <div class="flex-1 space-y-2">
            <Skeleton height="h-4" width="w-1/2" />
            <Skeleton height="h-3" width="w-1/4" />
          </div>
        </div>
      </div>
    `,
  }),
};

export const TextBlock: Story = {
  render: () => ({
    components: { Skeleton },
    template: `
      <div class="space-y-2">
        <Skeleton height="h-4" width="w-full" />
        <Skeleton height="h-4" width="w-5/6" />
        <Skeleton height="h-4" width="w-3/4" />
      </div>
    `,
  }),
};