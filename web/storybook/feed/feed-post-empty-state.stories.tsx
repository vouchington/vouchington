import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { FeedPostEmptyState } from '@/components/feed/feed-post-empty-state'
import { StoryFrame } from '@/storybook/story-frame'

const meta = {
  title: 'Feed/Feed Post Empty State',
  component: FeedPostEmptyState,
} satisfies Meta<typeof FeedPostEmptyState>

export default meta
type Story = StoryObj<typeof meta>

const labels = {
  yourFeedIsEmpty: 'Your feed is empty',
  followTopicsAndPeople:
    'Posts from topics and people you follow, and from communities you joined, appear here',
  noPostsFromPeople: 'No posts from people you follow',
  followPeople: 'Posts from people you follow appear here',
  noPostsYet: 'No posts yet',
  followSomeTopics: 'Posts from topics you follow appear here',
  browseTopics: 'Browse topics',
  browseFollowedTopics: 'Browse topics',
  joinCommunities: 'Posts from communities you joined appear here',
  browseCommunities: 'Browse communities',
  findFriends: 'Find friends',
}

export const AllPosts: Story = {
  args: { feedType: 'any', labels },
  render: args => (
    <StoryFrame>
      <FeedPostEmptyState {...args} />
    </StoryFrame>
  ),
}

export const FollowedPeople: Story = {
  args: { feedType: 'follow_users', labels },
  render: args => (
    <StoryFrame>
      <FeedPostEmptyState {...args} />
    </StoryFrame>
  ),
}

export const FollowedTopics: Story = {
  args: { feedType: 'follow_topics', labels },
  render: args => (
    <StoryFrame>
      <FeedPostEmptyState {...args} />
    </StoryFrame>
  ),
}

export const JoinedCommunities: Story = {
  args: { feedType: 'follow_communities', labels },
  render: args => (
    <StoryFrame>
      <FeedPostEmptyState {...args} />
    </StoryFrame>
  ),
}
