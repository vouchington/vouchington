import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  makeClusterItem,
  makeClusterResult,
} from '@/test-helpers/components/news/news-item-cluster-list.mock-support'
import {
  makeRssFeedItemsFeedResponse,
  makeStoryMemberPageResponse,
} from '@/test-helpers/api-responses/rss-feed-items'
import { getStoryMemberPage } from '@/lib/api/client/stories'
import { useNewsItemClusters } from '@/components/news/use-news-item-clusters'

vi.mock(import('@/lib/api/client/stories'), async importOriginal => ({
  ...(await importOriginal()),
  getStoryMemberPage: vi.fn<VitestLooseMock>(),
}))

describe('story continuation retry ownership', () => {
  beforeEach(() => {
    vi.mocked(getStoryMemberPage).mockReset()
  })

  it('retries the failed next cursor after a loaded page', async () => {
    const primary = makeClusterItem('primary', 'Primary')
    const firstPeer = makeClusterItem('peer-1', 'First peer')
    const nextPeer = makeClusterItem('peer-2', 'Next peer')
    const page = {
      ...makeRssFeedItemsFeedResponse({ rssFeedItems: [primary] }),
      results: [makeClusterResult(primary.id, 'story-1')],
      story_member_pages: {
        'story-1': {
          item_ids: [],
          page_info: { has_next_page: true, start_cursor: null, end_cursor: 'preview' },
        },
      },
    }
    const continuation = makeStoryMemberPageResponse({
      item_ids: [firstPeer.id],
      rss_feed_items: { [firstPeer.id]: firstPeer },
      page_info: { has_next_page: true, start_cursor: 'preview', end_cursor: 'failed-next' },
    })
    const { result } = renderHook(() => useNewsItemClusters(page, '', {}))
    vi.mocked(getStoryMemberPage).mockResolvedValueOnce(continuation)
    await act(async () => result.current.handleLoadStoryMore('story-1'))
    vi.mocked(getStoryMemberPage).mockRejectedValueOnce(new Error('next page failed'))
    await act(async () => result.current.handleLoadStoryMore('story-1'))
    vi.mocked(getStoryMemberPage).mockResolvedValueOnce(
      makeStoryMemberPageResponse({
        item_ids: [nextPeer.id],
        rss_feed_items: { [nextPeer.id]: nextPeer },
      }),
    )
    await act(async () => result.current.handleLoadStoryMore('story-1'))
    expect(getStoryMemberPage).toHaveBeenLastCalledWith('story-1', {
      after: 'failed-next',
      excludeItemId: primary.id,
    })
    expect(result.current.visibleClusters[0]?.storyItems.map(item => item.id)).toEqual([
      firstPeer.id,
      nextPeer.id,
    ])
    expect(result.current.visibleClusters[0]?.storyLoadError).toBe(false)
  })
})
