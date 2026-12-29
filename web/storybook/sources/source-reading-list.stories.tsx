import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { RssFeedListItem } from '@/components/sources/rss-feed-list-item'
import { SourceReadingList } from '@/components/sources/source-reading-list'
import { rssFeeds } from '@/storybook/entities/fixtures/feeds'
import { StoryFrame } from '@/storybook/story-frame'

const meta = {
  title: 'Sources/Source Reading List',
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const MixedSources: Story = {
  render: () => (
    <StoryFrame>
      <SourceReadingList
        ids={rssFeeds.map(feed => feed.id)}
        queryKey='all'
      >
        {rssFeeds.map(feed => (
          <RssFeedListItem
            key={feed.id}
            feed={feed}
          />
        ))}
      </SourceReadingList>
    </StoryFrame>
  ),
}
