import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { FeedSubFilterTabs } from '@/components/feed/feed-sub-filter-tabs'
import { StoryFrame } from '@/storybook/story-frame'

const meta = {
  title: 'Feed/Feed Sub Filter Tabs',
  component: FeedSubFilterTabs,
  render: args => (
    <StoryFrame>
      <FeedSubFilterTabs {...args} />
    </StoryFrame>
  ),
} satisfies Meta<typeof FeedSubFilterTabs>

export default meta
type Story = StoryObj<typeof meta>

export const Posts: Story = {
  args: { category: 'posts', activeFilterPath: '/feed/posts/communities' },
}

export const News: Story = {
  args: { category: 'news', activeFilterPath: '/feed/news' },
}

export const ReferralLinks: Story = {
  args: { category: 'referral-links', activeFilterPath: '/feed/referral-links/mutual' },
}
