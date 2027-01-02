import '@/test-helpers/i18n/mock-json-messages'
import '@/test-helpers/components/news/news-item-cluster-list.mock-support'
import { listsPage } from '@/test-helpers/app/lists-feed'
import { getPaginatedPage } from '@/lib/api/client'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import type { ListsFeedResponseBody } from '@/types/api-responses'
import { FeedStyleProvider } from '@/lib/preferences/feed-style-context'
import { projectListCards } from '@/lib/view-models/list-cards'
import { FollowedListsFeed } from './followed-lists-feed'
import { ContentLimitsContext } from '@/components/content-limits/content-limits-context'
import { Navigation } from '@/components/rss-feed-items/rss-item-navigation-context'
import { RssFeedItemModalShell } from '@/components/rss-feed-items/rss-feed-item-modal-shell'
import { createNavMock } from '@/test-helpers/next-navigation-mock'
import type { ContentLimitsResponse } from '@/lib/content-limits'
import { DEFAULT_READER_LIMITS } from '@ts-shared/utils/reader-limits'

vi.mock(import('@/components/admin/admin-moderation-button'), () => ({ default: () => <div /> }))
vi.mock(import('@/components/rss-feed-items/stepped-rss-article'), () => ({
  RssArticle: () => <article />,
}))

function feed(page: ListsFeedResponseBody, inline = false) {
  return (
    <FeedStyleProvider>
      <FollowedListsFeed
        initialData={projectListCards(page)}
        inline={inline}
        limit={10}
        maxPages={2}
      />
    </FeedStyleProvider>
  )
}

describe('FollowedListsFeed', () => {
  it('shares one hidden-page budget per Next and continues from the last cursor', async () => {
    const nav = createNavMock()
    onTestFinished(nav.reset)
    const id = crypto.randomUUID()
    const first = listsPage(['article'], 'cursor-1')
    first.rss_feed_items[id] = { ...first.rss_feed_items.article!, id }
    first.list_items.article!.entity_id = id
    const reader = { ...DEFAULT_READER_LIMITS, empty_page_limit: 2 }
    vi.mocked(getPaginatedPage)
      .mockResolvedValueOnce(listsPage([], 'cursor-2'))
      .mockResolvedValueOnce(listsPage([], 'cursor-3'))
      .mockResolvedValueOnce(listsPage([], 'cursor-4'))
      .mockResolvedValueOnce(listsPage(['article-next']))
    nav.setSearchParams(`rss_item=${id}`)
    const push = vi.fn<(url: string) => void>()
    render(
      <ContentLimitsContext value={{ reader } as ContentLimitsResponse}>
        <FeedStyleProvider>
          <FollowedListsFeed
            initialData={projectListCards(first)}
            inline={false}
            limit={10}
            maxPages={2}
          >
            <Navigation value={{ push }}>
              <RssFeedItemModalShell
                currentItemId={id}
                title='Article'
                closeUrl='/'
              >
                Article content
              </RssFeedItemModalShell>
            </Navigation>
          </FollowedListsFeed>
        </FeedStyleProvider>
      </ContentLimitsContext>,
    )
    const next = screen.getByRole('button', { name: 'Next' })
    await act(async () => {
      fireEvent.click(next)
    })
    expect(getPaginatedPage).toHaveBeenCalledTimes(2)
    expect(push).not.toHaveBeenCalled()
    expect(next).toBeEnabled()
    await act(async () => {
      fireEvent.click(next)
    })
    expect(getPaginatedPage).toHaveBeenNthCalledWith(3, '/api/v1/lists/feed', {
      after: 'cursor-3',
      limit: 10,
    })
    expect(push).toHaveBeenCalledWith(expect.stringContaining('rss_item=article-next'), 'button')
  })

  it('keeps mixed cards in list order and retains later pages on modal navigation', async () => {
    const first = listsPage(['article one', 'post two', 'article three'], 'cursor-1')
    const next = listsPage(['older', 'post four'])
    next.list_items.older!.entity_id = 'post two'
    next.list_items.older!.list_name = 'Older list'
    next.posts['post two'] = first.posts['post two']!
    vi.mocked(getPaginatedPage).mockResolvedValueOnce(next)
    const { rerender } = render(feed(first))
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    expect(await screen.findByText('post four')).toBeVisible()
    rerender(feed({ ...first }))
    expect(
      screen.getAllByText(/^(article|post) (one|two|three|four)$/).map(el => el.textContent),
    ).toEqual(['article one', 'post two', 'article three', 'post four'])
    expect(screen.queryByText('Older list')).toBeNull()
    expect(screen.getAllByRole('link', { name: 'Weekend' })).toHaveLength(4)
  })

  it('reports a continuation error and retries from the same cursor', async () => {
    vi.mocked(getPaginatedPage)
      .mockRejectedValueOnce(new Error('unavailable'))
      .mockResolvedValueOnce(listsPage(['second']))
    render(feed(listsPage(['first'], 'cursor-1')))
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    const retry = await screen.findByRole('button', { name: 'Retry' })
    expect(screen.getByRole('alert')).toBeVisible()
    fireEvent.click(retry)
    expect(await screen.findByText('second')).toBeInTheDocument()
    expect(getPaginatedPage).toHaveBeenLastCalledWith('/api/v1/lists/feed', {
      after: 'cursor-1',
      limit: 10,
    })
  })

  it('bounds empty continuation requests to the server window and keeps inline bodies', async () => {
    const next = listsPage(['article'])
    next.rss_feed_item_content_html = { article: '<p>The whole article</p>' }
    vi.mocked(getPaginatedPage)
      .mockResolvedValueOnce(listsPage([], 'cursor-2'))
      .mockResolvedValueOnce(listsPage([], 'cursor-3'))
      .mockResolvedValueOnce(next)
    render(feed(listsPage(['first'], 'cursor-1'), true))
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    const more = await screen.findByRole('button', { name: 'Load more' })
    expect(getPaginatedPage).toHaveBeenCalledTimes(2)
    expect(screen.getByText('first')).toBeVisible()
    fireEvent.click(more)
    expect(await screen.findByText('The whole article')).toBeVisible()
    expect(getPaginatedPage).toHaveBeenLastCalledWith('/api/v1/lists/feed', {
      after: 'cursor-3',
      limit: 10,
    })
  })

  it.each([{ ids: [] }, { ids: ['first'] }])(
    'shows the end message after an empty continuation from $ids',
    async ({ ids }) => {
      vi.mocked(getPaginatedPage).mockResolvedValueOnce(listsPage([]))
      render(feed(listsPage(ids, 'cursor-1')))
      fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
      expect(await screen.findByText('End of list')).toBeInTheDocument()
      expect(screen.queryByText('No items yet')).toBeNull()
      expect(screen.queryAllByText('first')).toHaveLength(ids.length)
    },
  )

  it.each(['success', 'failure'])(
    'ignores stale continuation %s after the query changes',
    async outcome => {
      const pending = Promise.withResolvers<ListsFeedResponseBody>()
      vi.mocked(getPaginatedPage).mockReturnValueOnce(pending.promise)
      const { rerender } = render(feed(listsPage(['old'], 'cursor-1')))
      fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
      rerender(feed(listsPage(['fresh'])))
      await act(async () => {
        if (outcome === 'success') pending.resolve(listsPage(['stale']))
        else pending.reject(new Error('previous session'))
      })
      expect(screen.getByText('fresh')).toBeInTheDocument()
      expect(screen.queryByText('stale')).toBeNull()
      expect(screen.queryByText('old')).toBeNull()
      expect(screen.queryByRole('alert')).toBeNull()
    },
  )
})
