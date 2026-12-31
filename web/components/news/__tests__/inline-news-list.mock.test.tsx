import { render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { makeRssFeedItem } from '@/test-helpers/api-responses'
import { projectMediaListing } from '@/lib/view-models/media-listing'
import { InlineNewsList } from '../inline-news-list'

vi.mock(import('../news-item-actions'), () => ({
  NewsItemActions: () => <button type='button'>Actions</button>,
}))
vi.mock(import('../news-item-header'), () => ({ NewsItemHeader: () => <div /> }))
vi.mock(import('@/components/shared/markdown-content'), () => ({
  MarkdownContent: ({ html }) => <div>{html}</div>,
}))

describe('inline article list', () => {
  it('renders the page body once, keeps the source link and falls back to excerpts', () => {
    const item = makeRssFeedItem({
      id: 'article',
      url: { id: 'link', url: 'https://example.org/story' },
      data: {
        title: 'Article',
        link: 'https://example.org/story',
        guid: 'article',
        description: 'Excerpt',
      },
    })
    const row = {
      id: item.id,
      __entity_type: 'rss_feed_item' as const,
      published_at: '2025-01-15T10:00:00Z',
      story_id: null,
    }
    const page = {
      results: [row, row],
      rss_feed_items: { article: item },
      rss_feed_item_elections: {},
      rss_feed_item_content_html: { article: 'Full body' },
      page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
    }
    const view = render(<InlineNewsList data={projectMediaListing(page, true)} />)
    const article = within(screen.getByRole('article'))
    expect(article.getByText('Full body')).toBeVisible()
    expect(article.getByRole('link', { name: 'Article' }).getAttribute('href')).toContain(
      'https://example.org/story',
    )
    expect(article.getByRole('button', { name: 'Actions' })).toBeVisible()
    view.unmount()
    render(<InlineNewsList data={projectMediaListing(page)} />)
    expect(screen.getByText('Excerpt')).toBeVisible()
  })
})
