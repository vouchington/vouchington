import { describe, expect, it } from 'vitest'
import type { SharesPage } from '@/lib/api/server/user-shares'
import { listsPage } from '@/test-helpers/app/lists-feed'
import { projectShares, withoutWithdrawnShares } from '../list-cards'

describe('Shared card projection', () => {
  const shared_at = '2026-01-01T00:00:00Z'
  const article = {
    shared_at,
    note: null,
    entity_type: 'rss_feed_item',
    entity_id: 'article',
    title: 'Title',
  } as const
  const page: SharesPage = {
    ...listsPage(['article', 'article2']),
    rss_feed_bookmarks: { feed: { follow: true } },
    shares_visibility: 'everyone',
    results: [
      { ...article, id: 'first' },
      { ...article, id: 'second', note: 'Read again' },
      { ...article, id: 'third', entity_id: 'article2' },
      { shared_at, note: null, id: 'removed', unavailable: true },
    ],
  }

  it('projects only card data and keeps unavailable rows owner-only', () => {
    const cards = projectShares(page, false)
    expect(cards).not.toHaveProperty('rss_feed_bookmarks')
    expect(cards).not.toHaveProperty('shares_visibility')
    expect(cards.entries.map(entry => entry.id)).toEqual(['first', 'second', 'third'])
    expect(cards.entries[1]).toEqual({
      id: 'second',
      item_type: 'rss_feed_item',
      entity_id: 'article',
      note: 'Read again',
      shared_at,
    })
    expect(projectShares(page, true).entries.at(-1)).toEqual({
      id: 'removed',
      item_type: 'unavailable',
      shared_at,
      note: null,
    })
  })

  it('keeps the article in Next until its last share is withdrawn', () => {
    const cards = projectShares(page, true)
    const once = withoutWithdrawnShares(cards, new Set(['first']))
    expect(once.entries.map(entry => entry.id)).toEqual(['second', 'third', 'removed'])
    expect(once.results.map(row => row.id)).toEqual(['article', 'article2'])
    const twice = withoutWithdrawnShares(cards, new Set(['first', 'second']))
    expect(twice.results.map(row => row.id)).toEqual(['article2'])
  })
})
