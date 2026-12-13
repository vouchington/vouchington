import { createTranslator } from '@ts-shared/ui-messages'
import { loadJsonMessages } from '@/lib/i18n/load-json-messages'
import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { TrendingFeeds } from '@/components/home/trending-feeds'
import type { TrendingFeedsViewModel } from '@/lib/view-models/homepage-view-models'
import { StoryFrame } from '@/storybook/story-frame'

const t = createTranslator('en', await loadJsonMessages('en'))

const meta = { title: 'Home/Trending Feeds' } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const feeds: TrendingFeedsViewModel = [
  {
    id: 'feed-card-guide',
    title: 'Card Rewards Weekly',
    displayName: 'Card Rewards',
    href: '/sources',
  },
  { id: 'feed-travel', title: 'Travel Points Journal', displayName: 'Travel', href: '/sources' },
]

export const WithFeeds: Story = {
  render: () => (
    <StoryFrame>
      <TrendingFeeds
        t={t}
        data={feeds}
      />
    </StoryFrame>
  ),
}
