import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { CommentReplyActions } from '@/components/comments/comment-reply-actions'
import { StoryFrame } from '@/storybook/story-frame'

const meta = {
  title: 'Comments/Comment Reply Actions',
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {
  render: () => (
    <StoryFrame width='max-w-md'>
      <CommentReplyActions
        canSubmit
        isSubmitting={false}
        showPreview={false}
        onTogglePreview={() => {}}
        showCancel
        onCancel={() => {}}
      />
    </StoryFrame>
  ),
}

export const SubmittingPreview: Story = {
  render: () => (
    <StoryFrame width='max-w-md'>
      <CommentReplyActions
        canSubmit
        isSubmitting
        showPreview
        onTogglePreview={() => {}}
        showCancel={false}
      />
    </StoryFrame>
  ),
}
