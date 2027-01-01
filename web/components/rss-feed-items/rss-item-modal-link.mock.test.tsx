import { createEvent, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RssItemNavProvider } from '@/lib/rss-item-nav-provider'
import { rssFeedItem } from '@/test-helpers/rss-feed-item-modal'
import { preloadArticle } from './preload-article'
import { RssItemModalLink } from './rss-item-modal-link'

vi.mock(import('./preload-article'), () => ({ preloadArticle: vi.fn<() => void>() }))

const HREF = '/news?q=banks&rss_item=listed'

describe('RssItemModalLink', () => {
  const originalUrl = window.location.href
  // jsdom cannot navigate, so stop the clicks the link leaves to the browser.
  const stopNavigation = (event: Event) => event.preventDefault()
  beforeEach(() => {
    vi.mocked(preloadArticle).mockClear()
    window.addEventListener('click', stopNavigation)
  })
  afterEach(() => {
    window.removeEventListener('click', stopNavigation)
    window.history.replaceState(null, '', originalUrl)
  })

  function click(listedId: string | null, init?: MouseEventInit) {
    window.history.replaceState(null, '', '/news?q=banks')
    render(
      <RssItemNavProvider
        orderedItemIds={['listed']}
        getArticle={
          listedId === null
            ? undefined
            : id =>
                id === listedId ? { rss_feed_item: rssFeedItem, content_html: null } : undefined
        }
      >
        <RssItemModalLink
          itemId='listed'
          href={HREF}
        >
          Open
        </RssItemModalLink>
      </RssItemNavProvider>,
    )
    const link = screen.getByRole('link', { name: 'Open' })
    expect(link).toHaveAttribute('href', HREF)
    fireEvent(link, createEvent.click(link, init))
  }

  it('adds the article to the address in the browser, so Back closes it', () => {
    const entries = window.history.length
    click('listed')
    expect(window.location.pathname + window.location.search).toBe(HREF)
    expect(window.history.length).toBe(entries + 1)
  })

  it.each([
    ['a new-tab click', 'listed', { metaKey: true }],
    ['a list without articles', null, undefined],
    ['an article the list no longer holds', 'other', undefined],
  ])('stays a normal link for %s', (_, listedId, init) => {
    click(listedId, init)
    expect(window.location.search).toBe('?q=banks')
  })

  it('loads the article view before the click', () => {
    render(
      <RssItemModalLink
        itemId='listed'
        href={HREF}
      >
        Open
      </RssItemModalLink>,
    )
    expect(preloadArticle).not.toHaveBeenCalled()
    fireEvent.pointerEnter(screen.getByRole('link', { name: 'Open' }))
    expect(preloadArticle).toHaveBeenCalledOnce()
  })
})
