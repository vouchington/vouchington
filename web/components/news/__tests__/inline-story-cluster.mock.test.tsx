import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import '@/test-helpers/components/news/card-menu-mocks.mock-support'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { unbookmarkEntity } from '@/lib/api/client/bookmarks'
import { getStoryMemberPage } from '@/lib/api/client/stories'
import { FeedStyleProvider } from '@/lib/preferences/feed-style-context'
import {
  makeClusterItem,
  makeClusterResult,
  makeClusterStoryPage,
  setClusterMockViewerId,
} from '@/test-helpers/components/news/news-item-cluster-list.mock-support'
import { setupInfiniteScrollObserverHarness } from '@/test-helpers/infinite-scroll-observer-harness'
import { NewsItemClusterList } from '../news-item-cluster-list'

vi.mock(import('@/lib/api/client/stories'), () => ({
  getStoryMemberPage: vi.fn<typeof getStoryMemberPage>(),
}))
vi.mock(import('@/lib/api/client/bookmarks'), async load => ({
  ...(await load()),
  unbookmarkEntity: vi.fn<typeof unbookmarkEntity>(),
}))
vi.mock(import('../news-item-actions'), () => ({
  NewsItemActions: ({ readAction }) => <div>{readAction}</div>,
}))
vi.mock(import('../news-item-header'), () => ({ NewsItemHeader: () => <div /> }))
vi.mock(import('@/components/shared/markdown-content'), () => ({
  MarkdownContent: ({ html }) => <div>{html}</div>,
}))

const data = {
  results: [makeClusterResult('lead', 'story')],
  rss_feed_items: {
    lead: makeClusterItem('lead', 'Lead article'),
    peer: makeClusterItem('peer', 'Related article'),
  },
  stories: {
    story: {
      id: 'story',
      title: 'Story headline',
      cluster_reason: null,
      published_at: null,
      official_rss_feed_item_id: 'lead',
    },
  },
  story_member_pages: { story: makeClusterStoryPage(['peer']) },
  rss_feed_item_content_html: { lead: 'Lead full text' },
  bookmarks: { peer: { read: true } },
  rss_feed_item_elections: {},
  page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
}

describe('inline reading of a story', () => {
  const observer = setupInfiniteScrollObserverHarness()
  beforeEach(() => setClusterMockViewerId('alice'))
  // Every sentinel looks alike, so compare the element itself.
  const isObserved = (element: Element) =>
    observer.mockObserve.mock.calls.some(([target]) => target === element)

  it('groups its articles under the story and shows each in full, with its own read state', async () => {
    const page = Promise.withResolvers<Awaited<ReturnType<typeof getStoryMemberPage>>>()
    vi.mocked(getStoryMemberPage).mockReturnValue(page.promise)
    render(
      <FeedStyleProvider>
        <NewsItemClusterList
          data={data}
          inline
        />
      </FeedStyleProvider>,
    )

    expect(screen.getByText('Story headline')).toBeVisible()
    expect(screen.getByText('Official source')).toBeVisible()
    expect(screen.getByText('Lead full text')).toBeVisible()
    expect(screen.queryByText('Related article')).not.toBeInTheDocument()
    expect(getStoryMemberPage).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: /1 related article$/i }))
    expect(getStoryMemberPage).toHaveBeenCalledExactlyOnceWith('story', { excludeItemId: 'lead' })
    const peer = screen.getByText('Related article').closest('article')!
    fireEvent.click(within(peer).getByRole('button', { name: /mark unread/i }))
    await waitFor(() => expect(unbookmarkEntity).toHaveBeenCalled())
    // Not tracked while the text is still loading: its end is not the end of the article.
    const end = peer.lastElementChild!
    expect(isObserved(end)).toBe(false)

    page.resolve({
      rss_feed_item_content_html: { peer: 'Related full text' },
    } as unknown as Awaited<ReturnType<typeof getStoryMemberPage>>)
    expect(await within(peer).findByText('Related full text')).toBeVisible()

    // Closing the related articles keeps each one mounted, so its saved or unread state stays.
    const toggle = screen.getByRole('button', { name: /1 related article$/i })
    fireEvent.click(toggle)
    fireEvent.click(toggle)
    const reopened = screen.getByText('Related article').closest('article')!
    expect(reopened).toBe(peer)
    expect(within(reopened).queryByRole('button', { name: /mark unread/i })).not.toBeInTheDocument()
    expect(isObserved(reopened.lastElementChild!)).toBe(false)
  })

  it('tracks a related article once its full text has loaded', async () => {
    vi.mocked(getStoryMemberPage).mockResolvedValue({
      rss_feed_item_content_html: { peer: 'Related full text' },
    } as unknown as Awaited<ReturnType<typeof getStoryMemberPage>>)
    render(
      <FeedStyleProvider>
        <NewsItemClusterList
          data={{ ...data, bookmarks: {} }}
          inline
        />
      </FeedStyleProvider>,
    )
    fireEvent.click(screen.getByRole('button', { name: /1 related article$/i }))
    const text = await screen.findByText('Related full text')
    const end = text.closest('article')!.lastElementChild!
    await waitFor(() => expect(isObserved(end)).toBe(true))

    // Hidden text is not tracked.
    observer.mockUnobserve.mockClear()
    fireEvent.click(screen.getByRole('button', { name: /1 related article$/i }))
    expect(observer.mockUnobserve).toHaveBeenCalledWith(end)
  })
})
