import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { FeedReferralLinksEmptyState } from '@/components/feed/feed-referral-links-empty-state'
import { ReferralLinkFeedList } from '@/components/feed/referral-link-feed-list'
import { StoryFrame } from '@/storybook/story-frame'

const meta = {
  title: 'Feed/Feed Referral Links Empty State',
  component: FeedReferralLinksEmptyState,
} satisfies Meta<typeof FeedReferralLinksEmptyState>

export default meta
type Story = StoryObj<typeof meta>

export const Empty: Story = {
  args: {
    title: 'No referral links yet',
    description: 'Follow friends to see their referral links.',
    findFriendsLabel: 'Find friends',
    shareYourLinksLabel: 'Share your links',
  },
  render: args => (
    <StoryFrame>
      <ReferralLinkFeedList
        data={{
          results: [],
          users: {},
          page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
        }}
        nextPageEndpoint='/api/v1/feeds/referral_links/follow_users'
        emptyState={<FeedReferralLinksEmptyState {...args} />}
      />
    </StoryFrame>
  ),
}
