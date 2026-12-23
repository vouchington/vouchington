import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { PostDetailBadges } from '@/components/posts/post-detail-badges'
import { StoryFrame } from '@/storybook/story-frame'
import { expectBadgesInsideRow, LONG_TOPIC, WIDE_PLAIN_BADGES } from './badge-row-fixtures'
import { badgeLabels, creditCardCommunity, discussionPost, reviewPost } from './fixtures'

const meta = {
  title: 'Posts/Post Detail Badges',
  component: PostDetailBadges,
} satisfies Meta

export default meta
type Story = StoryObj

const reviewTopicIds = new Set(
  (reviewPost.review_topic_ratings ?? []).map(rating => rating.topic_id),
)

export const Review: Story = {
  render: () => (
    <StoryFrame width='max-w-xl'>
      <PostDetailBadges
        categoryTopics={(reviewPost.post_related_topics ?? []).filter(
          topic => !reviewTopicIds.has(topic.id),
        )}
        postType={reviewPost.post_type}
        broadcast={reviewPost.broadcast}
        privacy={reviewPost.privacy}
        locked={false}
        reviewRatings={(reviewPost.review_topic_ratings ?? []).flatMap(rating =>
          rating.topic
            ? [
                {
                  topicId: rating.topic_id,
                  topic: rating.topic,
                  rating: rating.rating,
                  ariaLabel: `${rating.topic.name}: ${rating.rating} out of 5 stars`,
                },
              ]
            : [],
        )}
        labels={{ ...badgeLabels, postType: 'Review' }}
      />
    </StoryFrame>
  ),
}

export const PrivateDiscussion: Story = {
  render: () => (
    <StoryFrame width='max-w-xl'>
      <PostDetailBadges
        categoryTopics={[]}
        postType={discussionPost.post_type}
        broadcast='followers'
        privacy='private'
        locked
        reviewRatings={[]}
        community={creditCardCommunity}
        labels={{ ...badgeLabels, postType: 'Discussion' }}
      />
    </StoryFrame>
  ),
}

export const WiderThanPage: Story = {
  render: () => (
    <StoryFrame width='max-w-60'>
      <PostDetailBadges
        categoryTopics={[]}
        postType={discussionPost.post_type}
        broadcast={WIDE_PLAIN_BADGES.broadcast}
        privacy={WIDE_PLAIN_BADGES.privacy}
        locked
        reviewRatings={[]}
        staffProvenance={WIDE_PLAIN_BADGES.staff_provenance}
        labels={{ ...badgeLabels, postType: 'Discussion' }}
      />
    </StoryFrame>
  ),
  play: ({ canvasElement }) =>
    expectBadgesInsideRow(canvasElement, 'post-detail-type-badge-discussion'),
}

export const LongTopicName: Story = {
  render: () => (
    <StoryFrame width='max-w-60'>
      <PostDetailBadges
        categoryTopics={[LONG_TOPIC]}
        postType={discussionPost.post_type}
        broadcast={discussionPost.broadcast}
        privacy={discussionPost.privacy}
        locked={false}
        reviewRatings={[]}
        labels={{ ...badgeLabels, postType: 'Discussion' }}
      />
    </StoryFrame>
  ),
  play: ({ canvasElement }) =>
    expectBadgesInsideRow(canvasElement, 'post-detail-type-badge-discussion'),
}
