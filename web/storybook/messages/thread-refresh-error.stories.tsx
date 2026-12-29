import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { ThreadRefreshError } from '@/components/messages/thread-refresh-error'

const meta = {
  title: 'Messages/Thread Refresh Error',
  component: ThreadRefreshError,
  args: {
    message: 'Could not refresh the latest messages.',
    refreshing: false,
    retry: async () => {},
  },
} satisfies Meta<typeof ThreadRefreshError>

export default meta
type Story = StoryObj<typeof meta>

export const Failed: Story = {}
export const Retrying: Story = { args: { refreshing: true } }
