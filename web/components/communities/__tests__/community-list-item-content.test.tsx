import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { CommunityListItemContent } from '../community-list-item-content'
import type { CommunityListItem } from '@/types/api-responses'
import type { CommunityListPageData } from '@/types/api-responses/community-list-pages'

const item = {
  id: 'item-1',
  community_id: 'community-1',
  entity_type: 'topic',
  entity_id: 'topic-1',
} as unknown as CommunityListItem

const data = {
  topics: {
    'topic-1': {
      id: 'topic-1',
      name: 'Planet Money (https://example.com/feed.xml)',
      slug: 'planet-money',
      topic_type: 'rss_feed',
    },
  },
} as unknown as CommunityListPageData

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
