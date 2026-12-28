import '@/test-helpers/i18n/mock-json-messages'
import { render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { AuthContext } from '@/lib/auth/context'
import { rssFeedItem } from '@/test-helpers/rss-feed-item-modal'
import { SteppedRssArticle } from './stepped-rss-article'

const read = vi.hoisted(() =>
  vi.fn<typeof import('@/lib/api/client/rss-feed-items').fetchRssFeedItemFollowContext>(),
)
const report = vi.hoisted(() => vi.fn<() => string>(() => 'Unavailable'))
vi.mock(import('@/lib/api/client/rss-feed-items'), () => ({ fetchRssFeedItemFollowContext: read }))
vi.mock(import('@/lib/on-error'), () => ({ default: report }))
vi.mock(import('./render-rss-article'), () => ({
  renderRssArticle: ({ response, followContext }) => (
    <article>
      {response.rss_feed_item.data.title}
      {followContext}
    </article>
  ),
}))

function openArticle(isAuthenticated: boolean) {
  return render(
    <AuthContext value={{ isAuthenticated, currentUser: null }}>
      <SteppedRssArticle
        closeUrl='/news'
        response={{ rss_feed_item: rssFeedItem, content_html: null }}
      />
    </AuthContext>,
  )
}

describe('follow context after an RSS step', () => {
  it('shows the article without a private read when signed out', () => {
    read.mockReset()
    openArticle(false)
    expect(screen.getByRole('article')).toHaveTextContent('YouTube RSS video')
    expect(read).not.toHaveBeenCalled()
  })

  it('shows signals for the new article and cancels on dismissal', async () => {
    read.mockReset().mockResolvedValue({
      positive_by_following: { total: 1, users: [] },
      negative_by_following: { total: 0, users: [] },
    })
    const { unmount } = openArticle(true)
    expect(await screen.findByText('Positive signals for this item')).toBeVisible()
    expect(read).toHaveBeenCalledExactlyOnceWith(rssFeedItem.id, expect.any(AbortSignal))
    unmount()
    expect(read.mock.calls[0]?.[1].aborted).toBe(true)
  })

  it('reports a failed context read while keeping the article visible', async () => {
    const err = new Error('unavailable')
    read.mockReset().mockRejectedValue(err)
    openArticle(true)
    await waitFor(() => expect(report).toHaveBeenCalledWith(err, expect.anything()))
    expect(screen.getByRole('article')).toHaveTextContent('YouTube RSS video')
  })
})
