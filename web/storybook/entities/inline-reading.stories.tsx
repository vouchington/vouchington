import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { InlineNewsItem } from '@/components/news/inline-news-item'
import { RssItemNavProvider } from '@/lib/rss-item-nav-provider'
import { EntityStoryFrame } from './entity-story-frame'
import { newsItems, newsResponse } from './entity-fixtures'

export default { title: 'Entities/Inline reading', component: InlineNewsItem } satisfies Meta<
  typeof InlineNewsItem
>

export const InlineReading: StoryObj = {
  render: () => (
    <EntityStoryFrame title='Full articles'>
      <RssItemNavProvider orderedItemIds={newsItems.map(item => item.id)}>
        <InlineNewsItem
          page={newsResponse}
          result={newsResponse.results[0]!}
          marked={false}
          observeEnd={() => () => undefined}
        />
      </RssItemNavProvider>
    </EntityStoryFrame>
  ),
}
