import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { queueEvent } from '@/lib/api/client/events'
import { FeedStyleProvider } from '@/lib/preferences/feed-style-context'
import {
  makeClusterItem,
  makeClusterResult,
  makeClusterStoryPage,
} from '@/test-helpers/components/news/news-item-cluster-list.mock-support'
import { setupInfiniteScrollObserverHarness } from '@/test-helpers/infinite-scroll-observer-harness'
import { NewsItemClusterList } from './news-item-cluster-list'

vi.mock(import('@/lib/api/client/events'), () => ({ queueEvent: vi.fn<typeof queueEvent>() }))

describe('Article impressions', () => {
  const observer = setupInfiniteScrollObserverHarness()

  it('counts a related card only when expanded and shifts the following article down', () => {
    const data = {
      results: [makeClusterResult('lead', 'story'), makeClusterResult('next')],
      rss_feed_items: {
        lead: makeClusterItem('lead', 'Lead article'),
        peer: makeClusterItem('peer', 'Related article'),
        next: makeClusterItem('next', 'Next article'),
      },
      story_member_pages: { story: makeClusterStoryPage(['peer']) },
      page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
      rss_feed_item_elections: {},
    }
    render(
      <FeedStyleProvider>
        <NewsItemClusterList
          data={data}
          impressions={{ list_kind: 'news' }}
        />
      </FeedStyleProvider>,
    )
    const peer = screen.getByText('Related article').closest('[data-rss-item-id]')!
    expect(observer.mockObserve).not.toHaveBeenCalledWith(peer)
    fireEvent.click(screen.getByRole('button', { name: /1 related article$/i }))
    expect(observer.mockObserve).toHaveBeenCalledWith(peer)
    observer.triggerIntersection(true, peer)
    observer.triggerIntersection(
      true,
      screen.getByText('Next article').closest('[data-rss-item-id]')!,
    )
    const fields = { type: 'impression', list_kind: 'news', item_kind: 'rss_feed_item' }
    expect(vi.mocked(queueEvent).mock.calls).toEqual([
      [{ ...fields, item_id: 'peer', position: 1 }],
      [{ ...fields, item_id: 'next', position: 2 }],
    ])
  })
})
