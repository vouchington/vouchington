import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { CommentReveals, PermalinkComment } from '@/components/comments/comment-fold'
import { StoryFrame } from '@/storybook/story-frame'
import { commentAuthor } from './comment-story-data'

const meta = {
  title: 'Comments/Folded comment',
  parameters: { auth: { currentUser: commentAuthor } },
} satisfies Meta
export default meta
export const Blocked: StoryObj<typeof meta> = {
  render: () => (
    <StoryFrame>
      <CommentReveals folded={['reply']}>
        <PermalinkComment
          id='reply'
          reason='blocked'
        >
          The restaurant closes at nine.
        </PermalinkComment>
      </CommentReveals>
    </StoryFrame>
  ),
}
