import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { CommunityListItemContent } from '../community-list-item-content'
import { makeTopic } from '@/test-helpers/api-responses/topics'
import type { CommunityListItem } from '@/types/api-responses'
import type { CommunityListPageData } from '@/types/api-responses/community-list-pages'

const topic = makeTopic({
  name: 'Planet Money (https://example.com/feed.xml)',
  topic_type: 'rss_feed',
})

const item = {
  __entity_type: 'community_list_item',
  id: 'item-1',
  community_id: 'community-1',
  item_type: 'topic',
  entity_id: topic.id,
  order_index: 0,
  added_by_id: 'user-1',
  created_at: '2026-01-01T00:00:00.000Z',
} satisfies CommunityListItem

const data = {
  page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
  results: [{ __entity_type: 'community_list_item', id: item.id }],
  community_list_items: { [item.id]: item },
  topics: { [topic.id]: topic },
} satisfies CommunityListPageData

describe('CommunityListItemContent', () => {
  it('shows an RSS source topic by its title, without the source URL', () => {
    render(
      <CommunityListItemContent
        item={item}
        itemType='topic'
        data={data}
      />,
    )
    expect(screen.getByRole('link', { name: 'Planet Money' })).toBeInTheDocument()
  })
})
