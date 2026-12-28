import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { CommentAnonymousOption } from '@/components/comments/comment-anonymous-option'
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
      <CommentAnonymousOption
        id='submitting'
        checked
        disabled
        onChange={() => {}}
      />
      <CommentReplyActions
        canSubmit
        isSubmitting
        showPreview
        onTogglePreview={() => {}}
        showCancel
        onCancel={() => {}}
      />
    </StoryFrame>
  ),
}
