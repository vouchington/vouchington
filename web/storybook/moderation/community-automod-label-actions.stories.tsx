import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { CommunityAutomodLabelActions } from '@/components/communities/community-automod-label-actions'

const meta = {
  title: 'Moderation/CommunityAutomodLabelActions',
  component: CommunityAutomodLabelActions,
  args: { disabled: false, onSubmit: () => {} },
} satisfies Meta<typeof CommunityAutomodLabelActions>

export default meta
type Story = StoryObj<typeof meta>

export const Held: Story = {
  args: { state: 'held' },
}

export const Approved: Story = {
  args: { state: 'approved' },
}
