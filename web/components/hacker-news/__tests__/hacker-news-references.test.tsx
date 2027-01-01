import '@/test-helpers/i18n/mock-json-messages'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import * as events from '@/lib/api/client/events'
import * as rssFeedItems from '@/lib/api/client/rss-feed-items'
import { makeRssFeedItem } from '@/test-helpers/api-responses'
import { describe, expect, it, vi } from 'vitest'
import { HackerNewsReferenceLabel } from '../hacker-news-reference-label'
import { HackerNewsReferencesAside } from '../hacker-news-references-aside'
import { HackerNewsReferencesMenu } from '../hacker-news-references-menu'
import { HackerNewsReferencesProvider } from '../hacker-news-references-context'

describe('HackerNewsReferenceLabel', () => {
  it('shows story and comment counts for items with references', () => {
    render(
      <HackerNewsReferencesProvider
        references={{ 'item-1': { story_count: 3, comment_count: 12 } }}
      >
        <HackerNewsReferenceLabel entityId='item-1' />
      </HackerNewsReferencesProvider>,
    )
    expect(screen.getByText('Seen on Hacker News · 3')).toBeInTheDocument()
    expect(screen.getByText('Mentioned · 12')).toBeInTheDocument()
  })

  it('uses the full wording when only comments reference the item', () => {
    render(
      <HackerNewsReferencesProvider references={{ 'item-1': { story_count: 0, comment_count: 2 } }}>
        <HackerNewsReferenceLabel entityId='item-1' />
      </HackerNewsReferencesProvider>,
    )
    expect(screen.getByText('Mentioned on Hacker News · 2')).toBeInTheDocument()
  })

  it('renders nothing without references', () => {
    const { container } = render(
      <HackerNewsReferencesProvider references={undefined}>
        <HackerNewsReferenceLabel entityId='item-1' />
      </HackerNewsReferencesProvider>,
    )
    expect(container).toBeEmptyDOMElement()
  })
})

describe('HackerNewsReferencesAside', () => {
  it('links every reference to Hacker News with nofollow', () => {
    render(
      <HackerNewsReferencesAside
        postId='post'
        references={{
          story_count: 1,
          comment_count: 1,
          stories: [
            {
              hacker_news_item_id: 11,
              points: 128,
              reply_count: 37,
              posted_at: '2026-01-15T12:00:00Z',
            },
          ],
          comments: [
            {
              hacker_news_item_id: 22,
              parent_story_item_id: 11,
              posted_at: '2026-01-16T09:30:00Z',
            },
          ],
        }}
      />,
    )
    const links = screen.getAllByRole('link')
    expect(links.map(link => link.getAttribute('href'))).toEqual([
      'https://news.ycombinator.com/item?id=11',
      'https://news.ycombinator.com/item?id=22',
    ])
    using queue = vi.spyOn(events, 'queueEvent').mockImplementation(() => {})
    fireEvent.click(links[1]!)
    expect(queue).toHaveBeenCalledExactlyOnceWith({
      type: 'click',
      page_kind: 'post',
      page_id: 'post',
      target_kind: 'hacker_news',
      target_id: '22',
    })
    for (const link of links) {
      expect(link).toHaveAttribute('rel', 'nofollow noopener noreferrer')
    }
  })

  it('renders nothing when there are no references', () => {
    const { container } = render(
      <HackerNewsReferencesAside
        postId='post'
        references={undefined}
      />,
    )
    expect(container).toBeEmptyDOMElement()
  })
})

describe('HackerNewsReferencesMenu', () => {
  const references = {
    story_count: 1,
    comment_count: 1,
    stories: [
      {
        hacker_news_item_id: 11,
        points: 128,
        reply_count: 37,
        posted_at: '2026-01-15T12:00:00Z',
      },
    ],
    comments: [
      { hacker_news_item_id: 22, parent_story_item_id: 11, posted_at: '2026-01-16T09:30:00Z' },
    ],
  }

  it('opens a menu linking every reference to Hacker News', async () => {
    render(
      <HackerNewsReferencesMenu
        itemId='rss'
        references={references}
      />,
    )
    fireEvent.keyDown(screen.getByRole('button', { name: /Seen on Hacker News · 1/ }), {
      key: 'Enter',
    })
    const links = await screen.findAllByRole('menuitem')
    using queue = vi.spyOn(events, 'queueEvent').mockImplementation(() => {})
    fireEvent.click(links[0]!)
    expect(queue).toHaveBeenCalledExactlyOnceWith({
      type: 'click',
      page_kind: 'rss_feed_item',
      page_id: 'rss',
      target_kind: 'hacker_news',
      target_id: '11',
    })
    expect(links.map(link => link.getAttribute('href'))).toEqual([
      'https://news.ycombinator.com/item?id=11',
      'https://news.ycombinator.com/item?id=22',
    ])
  })

  it('labels the trigger by comment count when there are no stories', () => {
    render(
      <HackerNewsReferencesMenu
        itemId='rss'
        references={{ ...references, story_count: 0, stories: [] }}
      />,
    )
    expect(screen.getByRole('button', { name: /Mentioned on Hacker News · 1/ })).toBeInTheDocument()
  })

  it('labels the trigger with the full count when the listed references are capped', () => {
    render(
      <HackerNewsReferencesMenu
        itemId='rss'
        references={{ ...references, story_count: 1234 }}
      />,
    )
    expect(screen.getByRole('button', { name: /Seen on Hacker News · 1,234/ })).toBeInTheDocument()
  })

  it('renders nothing when there are no references', () => {
    const { container } = render(
      <HackerNewsReferencesMenu
        itemId='rss'
        references={undefined}
      />,
    )
    expect(container).toBeEmptyDOMElement()
  })

  describe('with only the counts of a list', () => {
    const openMenu = () =>
      fireEvent.keyDown(screen.getByRole('button', { name: /Seen on Hacker News · 1/ }), {
        key: 'Enter',
      })
    const renderInList = () =>
      render(
        <HackerNewsReferencesProvider references={{ rss: { story_count: 1, comment_count: 1 } }}>
          <HackerNewsReferencesMenu itemId='rss' />
        </HackerNewsReferencesProvider>,
      )
    const response = {
      rss_feed_item: makeRssFeedItem({ id: 'rss' }),
      content_html: null,
      rss_feed_item_hacker_news_references: { rss: references },
    }

    it('loads the entries once, when the menu first opens', async () => {
      using load = vi.spyOn(rssFeedItems, 'fetchRssFeedItem').mockResolvedValue(response)
      renderInList()
      expect(load).not.toHaveBeenCalled()
      openMenu()
      const links = await screen.findAllByRole('menuitem')
      expect(links).toHaveLength(2)
      fireEvent.keyDown(links[0]!, { key: 'Escape' })
      await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
      openMenu()
      expect(await screen.findAllByRole('menuitem')).toHaveLength(2)
      expect(load).toHaveBeenCalledExactlyOnceWith('rss', expect.any(AbortSignal))
    })

    it('says so when loading fails and tries again on the next open', async () => {
      using load = vi
        .spyOn(rssFeedItems, 'fetchRssFeedItem')
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValueOnce(response)
      renderInList()
      openMenu()
      const alert = await screen.findByRole('alert')
      fireEvent.keyDown(alert, { key: 'Escape' })
      await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
      openMenu()
      expect(await screen.findAllByRole('menuitem')).toHaveLength(2)
      expect(load).toHaveBeenCalledTimes(2)
    })
  })
})
