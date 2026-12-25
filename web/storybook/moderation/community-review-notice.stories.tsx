import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { expect, within } from 'storybook/test'
import { CommunityReviewNotice } from '@/components/moderation/notices/community-review-notice'
import { StoryFrame } from '@/storybook/story-frame'

const meta = {
  title: 'Moderation/Community Review Notice',
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const PendingApproval: Story = {
  render: () => (
    <StoryFrame>
      <CommunityReviewNotice state='pending_approval' />
    </StoryFrame>
  ),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toBeVisible()
  },
}

export const AutomodHeld: Story = {
  render: () => (
    <StoryFrame>
      <CommunityReviewNotice state='automod_held' />
    </StoryFrame>
  ),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toBeVisible()
  },
}

export const CommunityRejected: Story = {
  render: () => (
    <StoryFrame>
      <CommunityReviewNotice
        state='community_rejected'
        rejectionReason='Off topic for this community.'
      />
    </StoryFrame>
  ),
  play: async ({ canvasElement }) => {
    const alert = within(canvasElement).getByRole('alert')
    await expect(alert).toBeVisible()
    await expect(alert).toHaveTextContent('Off topic for this community.')
  },
}

export const CommunityRejectedWithoutReason: Story = {
  render: () => (
    <StoryFrame>
      <CommunityReviewNotice state='community_rejected' />
    </StoryFrame>
  ),
  play: async ({ canvasElement }) => {
    const alert = within(canvasElement).getByRole('alert')
    await expect(alert).toBeVisible()
    await expect(canvasElement.querySelector('[data-pw="community-rejection-reason"]')).toBeNull()
  },
}

export const CommunityRemoved: Story = {
  render: () => (
    <StoryFrame>
      <CommunityReviewNotice state='community_removed' />
    </StoryFrame>
  ),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toBeVisible()
  },
}
