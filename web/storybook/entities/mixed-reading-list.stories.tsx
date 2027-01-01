import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { MixedCardList } from '@/components/lists/mixed-card-list'
import { projectListItems } from '@/lib/view-models/list-cards'
import { newsItems, newsResponse, posts, postsResponse } from './entity-fixtures'
import { EntityStoryFrame } from './entity-story-frame'

const meta = {
  title: 'Entities/Mixed reading list',
  parameters: { auth: { currentUser: null } },
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const MixedReadingList: Story = {
  render: () => {
    const shared = {
      __entity_type: 'list_item' as const,
      list_id: 'reading',
      created_at: posts[0]!.created_at,
      entity_label: null,
      media_type: null,
    }
    const data = projectListItems(
      {
        ...newsResponse,
        ...postsResponse,
        results: [
          { __entity_type: 'list_item', id: 'article' },
          { __entity_type: 'list_item', id: 'discussion' },
        ],
        list_items: {
          article: {
            ...shared,
            id: 'article',
            item_type: 'rss_feed_item',
            entity_id: newsItems[0]!.id,
            order_index: 0,
            path: '/news',
          },
          discussion: {
            ...shared,
            id: 'discussion',
            item_type: 'post',
            entity_id: posts[0]!.id,
            order_index: 1,
            path: '/posts',
          },
        },
      },
      () => 'Weekend reading',
    )
    return (
      <EntityStoryFrame title='Followed lists'>
        <MixedCardList data={data} />
      </EntityStoryFrame>
    )
  },
}
