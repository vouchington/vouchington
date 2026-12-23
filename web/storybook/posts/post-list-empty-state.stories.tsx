import type { ComponentProps } from 'react'
import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { PostListEmptyState } from '@/components/posts/post-list-empty-state'
import { postRouteConfigs } from '@/lib/route-configs'
import { useTranslations } from '@/lib/i18n/use-translations'
import { StoryFrame } from '@/storybook/story-frame'

type EmptyStateProps = ComponentProps<typeof PostListEmptyState>

function EmptyStateStory(props: Omit<EmptyStateProps, 't'>) {
  return (
    <PostListEmptyState
      {...props}
      t={useTranslations()}
    />
  )
}

const meta = {
  title: 'Posts/Post List Empty State',
  component: EmptyStateStory,
} satisfies Meta<typeof EmptyStateStory>

export default meta
type Story = StoryObj<typeof meta>

export const CanCreate: Story = {
  args: { config: postRouteConfigs.reviews, isAuthenticated: true, hasSearch: false },
  render: args => (
    <StoryFrame width='max-w-xl'>
      <EmptyStateStory {...args} />
    </StoryFrame>
  ),
}

export const SignInToCreate: Story = {
  args: { config: postRouteConfigs.reviews, isAuthenticated: false, hasSearch: false },
  render: args => (
    <StoryFrame width='max-w-xl'>
      <EmptyStateStory {...args} />
    </StoryFrame>
  ),
}
