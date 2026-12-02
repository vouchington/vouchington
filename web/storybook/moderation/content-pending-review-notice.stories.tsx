import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { expect, within } from 'storybook/test'
import { ContentPendingReviewNotice } from '@/components/moderation/notices/content-pending-review-notice'
import { StoryFrame } from '@/storybook/story-frame'

const meta = {
  title: 'Moderation/Content Pending Review Notice',
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {
  render: () => (
    <StoryFrame>
      <ContentPendingReviewNotice />
    </StoryFrame>
  ),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toBeVisible()
  },
}
