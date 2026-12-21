import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { PostCommentsSkeleton } from '@/components/posts/post-comments-skeleton'

const meta = {
  component: PostCommentsSkeleton,
  title: 'Posts/PostCommentsSkeleton',
} satisfies Meta<typeof PostCommentsSkeleton>
export default meta
export const Default: StoryObj<typeof meta> = {}
