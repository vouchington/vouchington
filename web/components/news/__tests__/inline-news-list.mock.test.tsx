import { act, render, screen, within } from '@testing-library/react'
import '@/test-helpers/components/news/card-menu-mocks.mock-support'
import { RSS_ITEM_HIDDEN_EVENT } from '@/lib/rss-item-modal'
import { describe, expect, it, vi } from 'vitest'
import { makeRssFeedItem } from '@/test-helpers/api-responses'
import { projectMediaListing } from '@/lib/view-models/media-listing'
import { getStoryMemberPage } from '@/lib/api/client/stories'
import { InlineNewsList } from '../inline-news-list'

vi.mock(import('@/lib/api/client/stories'), () => ({
  getStoryMemberPage: vi.fn<typeof getStoryMemberPage>(),
}))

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

  it('says why an item matched when it has Hacker News references', () => {
    const item = makeRssFeedItem({ id: 'referenced' })
    const data = projectMediaListing({
      results: [
        {
          id: item.id,
          __entity_type: 'rss_feed_item',
          published_at: item.published_at,
          story_id: null,
        },
      ],
      rss_feed_items: { referenced: item },
      rss_feed_item_elections: {},
      rss_feed_item_hacker_news_references: { referenced: { story_count: 1, comment_count: 2 } },
      page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
    })
    render(<InlineNewsList data={data} />)
    expect(screen.getByText(/Seen on Hacker News/)).toBeVisible()
  })

  it('opens the story members from the preview and loads continuation members', async () => {
    const primary = makeRssFeedItem({
      id: 'primary',
      url: { id: 'primary-url', url: 'https://example.org/primary' },
      data: { title: 'Primary article', link: 'https://example.org/primary', guid: 'primary' },
    })
    const member = makeRssFeedItem({
      id: 'member',
      url: { id: 'member-url', url: 'https://example.org/member' },
      data: { title: 'Member article', link: 'https://example.org/member', guid: 'member' },
    })
    const continued = makeRssFeedItem({
      id: 'continued',
      url: { id: 'continued-url', url: 'https://example.org/continued' },
      data: {
        title: 'Continued article',
        link: 'https://example.org/continued',
        guid: 'continued',
      },
    })
    vi.mocked(getStoryMemberPage).mockResolvedValue({
      story: {
        id: 'story',
        title: null,
        cluster_reason: null,
        published_at: null,
        official_rss_feed_item_id: null,
      },
      item_ids: ['continued'],
      page_info: { has_next_page: false, start_cursor: 'cursor', end_cursor: null },
      rss_feed_items: { continued },
      rss_feed_item_elections: {},
      rss_feed_item_embeds: {},
      rss_feed_item_thumbnail_url: {},
      rss_feed_item_content_html: {},
      related_posts_by_url_id: {},
      story_post_ids: {},
      posts: {},
      posts_metrics: {},
      bookmarks: {},
      election_votes: {},
      rss_feed_bookmarks: {},
    })
    const row = {
      id: primary.id,
      __entity_type: 'rss_feed_item' as const,
      published_at: '2025-01-15T10:00:00Z',
      story_id: 'story',
    }
    render(
      <InlineNewsList
        data={projectMediaListing({
          results: [row, { ...row, id: 'delivery', entity_id: member.id, delivery_type: 'share' }],
          rss_feed_items: { primary, member },
          rss_feed_item_elections: {},
          story_member_pages: {
            story: {
              item_ids: ['member'],
              page_info: { has_next_page: true, start_cursor: null, end_cursor: 'cursor' },
            },
          },
          page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
        })}
      />,
    )

    expect(screen.getAllByRole('article')).toHaveLength(2)
    expect(document.querySelectorAll('details')).toHaveLength(1)
    const details = document.querySelector('details')
    expect(details).not.toBeNull()
    details!.open = true
    expect(within(details!).getByRole('link', { name: 'Member article' })).toHaveAttribute(
      'href',
      'https://example.org/member?utm_source=voucha.ai&utm_medium=referral',
    )
    const continuationButton = screen
      .getAllByRole('button')
      .find(button => button.textContent?.toLowerCase().includes('load'))
    expect(continuationButton).toBeDefined()
    continuationButton?.focus()
    continuationButton?.click()
    expect(await screen.findByRole('link', { name: 'Continued article' })).toBeVisible()
    expect(document.activeElement).toHaveAttribute('data-focus-list-end')
    expect(getStoryMemberPage).toHaveBeenCalledWith('story', {
      after: 'cursor',
      excludeItemId: 'primary',
    })
    act(() => {
      window.dispatchEvent(new CustomEvent(RSS_ITEM_HIDDEN_EVENT, { detail: { id: member.id } }))
    })
    expect(screen.getAllByRole('article')).toHaveLength(1)
    expect(screen.queryByText('Member article')).not.toBeInTheDocument()
    expect(screen.getByText('Continued article')).toBeVisible()
  })

  it('shows the sender’s note and its report control on a shared item', () => {
    const item = makeRssFeedItem({ id: 'shared' })
    render(
      <InlineNewsList
        data={projectMediaListing({
          results: [
            {
              id: 'delivery',
              entity_id: item.id,
              __entity_type: 'rss_feed_item',
              delivery_type: 'share',
              published_at: '2025-01-15T10:00:00Z',
              story_id: null,
              shared_by_id: 'sender',
              note: 'Read the second half',
            },
          ],
          rss_feed_items: { shared: item },
          rss_feed_item_elections: {},
          users: { sender: { id: 'sender', username: 'sender', account_type: null } },
          page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
        })}
      />,
    )

    const article = within(screen.getByRole('article'))
    expect(article.getByText('Read the second half')).toBeVisible()
    expect(article.getByRole('button', { name: /report/i })).toBeVisible()
  })
})
