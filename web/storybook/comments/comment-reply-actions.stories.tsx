import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { CommentReplyActions, ReplyAnonymity } from '@/components/comments/comment-reply-actions'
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
      <ReplyAnonymity
        parentId='submitting'
        isAnonymous
        disabled
        setIsAnonymous={() => {}}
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
