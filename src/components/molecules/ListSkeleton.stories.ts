// src/components/molecules/ListSkeleton.stories.ts

import type { Meta, StoryObj } from '@storybook/vue3';
import ListSkeleton from './ListSkeleton.vue';

const meta: Meta<typeof ListSkeleton> = {
  component: ListSkeleton,
  tags: ['autodocs'],
  argTypes: {
    rows: { control: 'number' },
    withCover: { control: 'boolean' },
  },
};

export default meta;

type Story = StoryObj<typeof ListSkeleton>;

export const Default: Story = {
  args: { rows: 6, withCover: true },
  render: (args) => ({
    components: { ListSkeleton },
    setup: () => ({ args }),
    template: '<ListSkeleton v-bind="args" />',
  }),
};

export const WithoutCover: Story = {
  args: { rows: 6, withCover: false },
  render: (args) => ({
    components: { ListSkeleton },
    setup: () => ({ args }),
    template: '<ListSkeleton v-bind="args" />',
  }),
};

export const Compact: Story = {
  args: { rows: 3, withCover: false },
  render: (args) => ({
    components: { ListSkeleton },
    setup: () => ({ args }),
    template: '<ListSkeleton v-bind="args" />',
  }),
};