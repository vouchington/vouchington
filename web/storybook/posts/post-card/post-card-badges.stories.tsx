import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { PostCardBadges } from '@/components/posts/post-card/post-card-badges'
import { StoryFrame } from '@/storybook/story-frame'
import { expectBadgesInsideRow, LONG_TOPIC, WIDE_PLAIN_BADGES } from '../badge-row-fixtures'
import { creditCardCommunity, discussionPost, reviewPost } from '../fixtures'

const meta = {
  title: 'Posts/Post Card Badges',
  component: PostCardBadges,
} satisfies Meta

export default meta
type Story = StoryObj

export const Review: Story = {
  render: () => (
    <StoryFrame width='max-w-xl'>
      <PostCardBadges post={reviewPost} />
    </StoryFrame>
  ),
}

export const Discussion: Story = {
  render: () => (
    <StoryFrame width='max-w-xl'>
      <PostCardBadges
        post={discussionPost}
        community={creditCardCommunity}
      />
    </StoryFrame>
  ),
}

/** No badge here is a link, so nothing in a scrolling row could take keyboard focus. */
export const WiderThanCard: Story = {
  render: () => (
    <StoryFrame width='max-w-60'>
      <PostCardBadges post={{ ...discussionPost, ...WIDE_PLAIN_BADGES, post_related_topics: [] }} />
    </StoryFrame>
  ),
  play: ({ canvasElement }) =>
    expectBadgesInsideRow(canvasElement, 'post-card-type-badge-discussion'),
}

export const LongTopicName: Story = {
  render: () => (
    <StoryFrame width='max-w-60'>
      <PostCardBadges post={{ ...discussionPost, post_related_topics: [LONG_TOPIC] }} />
    </StoryFrame>
  ),
  play: ({ canvasElement }) =>
    expectBadgesInsideRow(canvasElement, 'post-card-type-badge-discussion'),
}
