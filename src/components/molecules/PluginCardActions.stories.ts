import type { Meta, StoryObj } from '@storybook/vue3';
import PluginCardActions from './PluginCardActions.vue';
import type { PluginCardAction } from './pluginCardAction';

const noop = () => undefined;

const connectedActions: PluginCardAction[] = [
  {
    testid: 'plugin-disconnect',
    label: 'Отключить',
    icon: 'logout',
    disabled: false,
    run: noop,
  },
  {
    testid: 'plugin-open',
    label: 'Открыть',
    icon: 'arrow-right',
    primary: true,
    disabled: false,
    run: noop,
  },
];

const statelessActions: PluginCardAction[] = [
  {
    testid: 'plugin-clear',
    label: 'Очистить',
    icon: 'trash',
    disabled: false,
    run: noop,
  },
  {
    testid: 'plugin-open',
    label: 'Открыть',
    icon: 'arrow-right',
    primary: true,
    disabled: false,
    run: noop,
  },
];

const meta: Meta<typeof PluginCardActions> = {
  component: PluginCardActions,
  tags: ['autodocs'],
};

export default meta;

type Story = StoryObj<typeof PluginCardActions>;

export const Connected: Story = {
  args: { actions: connectedActions },
};

export const Stateless: Story = {
  args: { actions: statelessActions },
};

export const Busy: Story = {
  args: {
    actions: [
      {
        testid: 'plugin-connect',
        label: 'Подключение…',
        icon: 'spinner',
        iconClass: 'animate-spin',
        primary: true,
        disabled: true,
        run: noop,
      },
    ],
  },
};
