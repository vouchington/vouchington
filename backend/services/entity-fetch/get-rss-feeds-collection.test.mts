import { it, expect, describe, beforeAll } from 'vitest'
import { createTestUser, insertTestRssFeedDirect } from '@voucha/test-helpers'
import { upsertRecentlyViewed } from '@services/recently-viewed'
import { getUserRssFeedsCollection } from './get-rss-feeds-collection.mts'
import { softDeleteLocalRssFeeds } from '../../test-helpers/data-stores/psql/rss-feeds.mts'
import type { PrivateUser } from '@services/users/types'

describe('getUserRssFeedsCollection', () => {
  let user: PrivateUser
  let rssFeedId: string

  beforeAll(async () => {
    user = await createTestUser()
    const feed = await insertTestRssFeedDirect({})
    rssFeedId = feed.id
    await upsertRecentlyViewed('rss_feed', rssFeedId, null, user.id)
  })

  it('returns recently viewed rss feeds when listType is viewed', async () => {
    const { results, page_info } = await getUserRssFeedsCollection(user.id, 'viewed')

    const ids = results.map(f => f.id)
    expect(ids).toContain(rssFeedId)
    expect(page_info.has_next_page).toBe(false)
  })

  it('filters viewed rss feeds by feedType when feedType matches', async () => {
    const { results } = await getUserRssFeedsCollection(user.id, 'viewed', {
      feedType: 'article',
    })

    const ids = results.map(f => f.id)
    expect(ids).toContain(rssFeedId)
  })

  it('excludes viewed rss feeds when feedType does not match', async () => {
    const { results } = await getUserRssFeedsCollection(user.id, 'viewed', {
      feedType: 'podcast',
    })

    const ids = results.map(f => f.id)
    expect(ids).not.toContain(rssFeedId)
  })

  it.each(['user', 'session'])(
    'walks viewed feeds in order for a %s past a deleted feed',
    async kind => {
      const owner =
        kind === 'user' ? (await createTestUser()).id : { sessionId: crypto.randomUUID() }
      const ids = []
      for (let i = 0; i < 5; i++) {
        ids.push((await insertTestRssFeedDirect({})).id)
      }
      await upsertRecentlyViewed(
        'rss_feed',
        ids,
        typeof owner === 'string' ? null : owner.sessionId,
        typeof owner === 'string' ? owner : null,
      )
      await softDeleteLocalRssFeeds([ids[1]!])

      let after: string | undefined
      for (const [index, expected] of [[ids[4], ids[3]], [ids[2]], [ids[0]]].entries()) {
        const page = await getUserRssFeedsCollection(owner, 'viewed', { limit: 2, after })
        expect(page.results.map(feed => feed.id)).toEqual(expected)
        expect(page.page_info.has_next_page).toBe(index < 2)
        after = page.page_info.end_cursor ?? undefined
      }
    },
  )

  it('rejects cursors from another owner or feed type', async () => {
    const owner = { sessionId: crypto.randomUUID() }
    await upsertRecentlyViewed(
      'rss_feed',
      [rssFeedId, (await insertTestRssFeedDirect({})).id],
      owner.sessionId,
      null,
    )
    const read = (after?: string, feedType?: 'article') =>
      getUserRssFeedsCollection(owner, 'viewed', { limit: 1, after, feedType })
    const after = (await read()).page_info.end_cursor!
    const filtered = (await read(undefined, 'article')).page_info.end_cursor!
    await expect(read(filtered)).rejects.toMatchObject({ status: 400 })
    await expect(read(after, 'article')).rejects.toMatchObject({ status: 400 })
    await expect(
      getUserRssFeedsCollection({ sessionId: crypto.randomUUID() }, 'viewed', { after }),
    ).rejects.toMatchObject({ status: 400 })
  })
})
