import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { InlineArticle } from '@/components/news/inline-article'
import { InlineNewsItem } from '@/components/news/inline-news-item'
import { RssItemNavProvider } from '@/lib/rss-item-nav-provider'
import { EntityStoryFrame } from './entity-story-frame'
import { newsItems, newsResponse, storyCurrentUser } from './entity-fixtures'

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

const LONG_CATEGORY = 'internationalinfrastructureprocurementandregulatorycompliancenotifications'

export const Article: StoryObj = {
  parameters: { auth: { currentUser: storyCurrentUser } },
  render: () => {
    const item = newsItems[0]!
    return (
      <EntityStoryFrame title='Full article'>
        <RssItemNavProvider orderedItemIds={[item.id]}>
          <InlineArticle
            item={{
              ...item,
              categories: [
                ...(item.categories ?? []),
                {
                  id: 'long',
                  category_text: LONG_CATEGORY,
                  topic: null,
                  hashtag: null,
                  votes_score_net: 0,
                },
              ],
            }}
            initialRead
            marked={false}
            observeEnd={() => () => undefined}
            contentHtml='<p>The full text of the article is shown in place.</p>'
            actions={readAction => <div className='flex justify-center'>{readAction}</div>}
          />
        </RssItemNavProvider>
      </EntityStoryFrame>
    )
  },
}
