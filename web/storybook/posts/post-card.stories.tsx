import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { PostCard } from '@/components/posts/post-card'
import {
  clearStoryMutationFixture,
  setStoryMutationFixture,
} from '@/storybook/mocks/story-mutation-fixture'
import { StoryFrame } from '@/storybook/story-frame'
import {
  creditCardCommunity,
  experiencePost,
  electionFor,
  htmlFor,
  metricsFor,
  reviewPost,
} from './fixtures'

const meta = {
  title: 'Posts/Post Card',
  component: PostCard,
  beforeEach() {
    setStoryMutationFixture()
    return () => clearStoryMutationFixture()
  },
} satisfies Meta

export default meta
type Story = StoryObj

export const Review: Story = {
  render: () => (
    <StoryFrame>
      <PostCard
        post={reviewPost}
        html={htmlFor(reviewPost)}
        election={electionFor(reviewPost)}
        metrics={metricsFor(reviewPost)}
        community={creditCardCommunity}
        hideDownCount={false}
      />
    </StoryFrame>
  ),
}

export const Experience: Story = {
  render: () => (
    <StoryFrame>
      <PostCard
        post={experiencePost}
        html={htmlFor(experiencePost)}
        election={electionFor(experiencePost)}
        metrics={metricsFor(experiencePost)}
        hideDownCount={false}
      />
    </StoryFrame>
  ),
}
