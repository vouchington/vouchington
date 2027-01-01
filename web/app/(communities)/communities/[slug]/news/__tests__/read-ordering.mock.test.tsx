import '@/test-helpers/components/shared/markdown-highlighter.mock-support'
import '@/test-helpers/i18n/mock-json-messages'
import { renderWhileTranslationsPend } from '@/test-helpers/i18n/read-before-translations'
import { describe, expect, it, vi } from 'vitest'
import CommunityNewsAllPage from '../page'

const mockGetCommunity = vi.hoisted(() => vi.fn<VitestLooseMock>())

vi.mock(import('@/lib/api/server'), () => ({
  getCommunity: mockGetCommunity,
  getCommunityNews: vi.fn<VitestLooseMock>(),
}))
vi.mock(
  import('@/components/news/news-item-cluster-list'),
  () =>
    ({
      NewsItemClusterList: () => null,
    }) as unknown as typeof import('@/components/news/news-item-cluster-list'),
)
vi.mock(
  import('@/components/news/news-filters'),
  () => ({ NewsFilters: () => null }) as unknown as typeof import('@/components/news/news-filters'),
)
vi.mock(
  import('@/components/news/recently-viewed-aside'),
  () =>
    ({
      RecentlyViewedAside: () => null,
    }) as unknown as typeof import('@/components/news/recently-viewed-aside'),
)
vi.mock(
  import('@/components/rss-feed-items/rss-feed-item-modal'),
  () =>
    ({
      RssFeedItemModal: () => null,
    }) as unknown as typeof import('@/components/rss-feed-items/rss-feed-item-modal'),
)
vi.mock(
  import('@/components/shared/link-select-dropdown'),
  () =>
    ({
      LinkSelectDropdown: () => null,
    }) as unknown as typeof import('@/components/shared/link-select-dropdown'),
)

describe('CommunityNewsPage read ordering', () => {
  it('starts the community read before translations resolve', async () => {
    await renderWhileTranslationsPend(mockGetCommunity, () =>
      CommunityNewsAllPage({
        params: Promise.resolve({ slug: 'rewards' }),
        searchParams: Promise.resolve({}),
      }),
    )

    expect(mockGetCommunity).toHaveBeenCalled()
  })
})
