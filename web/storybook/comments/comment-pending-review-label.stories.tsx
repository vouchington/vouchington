import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { CommentPendingReviewLabel } from '@/components/comments/comment-pending-review-label'
import { StoryFrame } from '@/storybook/story-frame'
import { commentPost } from './comment-story-data'

const meta = {
  title: 'Comments/Comment Pending Review Label',
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const Pending: Story = {
  render: () => (
    <StoryFrame width='max-w-xl'>
      <CommentPendingReviewLabel post={{ ...commentPost, clearance_status: 'pending' }} />
    </StoryFrame>
  ),
}
