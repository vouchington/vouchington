import { describe, expect, it, onTestFinished, vi } from 'vitest'
import type { readPool } from '@data-stores/psql'
import { createTestUser, followRssFeed } from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestStoryMembers } from '@voucha/test-helpers/entities/story-member-pages'
import {
  createUnreachablePool,
  oneConnectionPerPool,
  recordPreparedStatements,
} from '@voucha/test-helpers/prepared-statement-recording'
import { warmNewsFeedConnections } from './warm-news-feed-connections.mts'

describe('warmNewsFeedConnections', () => {
  it('prepares the statements that a signed-in news feed load runs', async () => {
    const user = await createTestUser()
    const { feed } = await createTestStoryMembers(2)
    await followRssFeed(user, feed.id)
    const request = createRequest()
    await request.authenticateAs(user)

    const statements = recordPreparedStatements()
    await warmNewsFeedConnections(oneConnectionPerPool())
    const warmed = statements.take()

    await request.get('/api/v1/feeds/rss_feed_items/any?limit=25&media_type=article').expect(200)
    // Inline reading asks for a shorter page.
    await request.get('/api/v1/feeds/rss_feed_items/any?limit=10&media_type=article').expect(200)
    await request.get('/api/v1/communities?limit=3').expect(200)
    const issued = statements.take()

    const expected = {
      read: [
        'getFeedStoryExpansions',
        'getPostIdsByUrlIds',
        'getRssFeedItemEmbedsByItems',
        'getRssFeedItemFeedIds',
        'getStoriesByIdBatch',
        'getStoryMemberPagesBatch',
        'getVisiblePostStoryIdsByStoryIds',
      ],
      write: ['getPrivateUserByAny', 'getRssFeedItemsByIdBatch', 'searchCommunities'],
    }
    for (const pool of ['read', 'write'] as const) {
      for (const annotation of expected[pool]) {
        const run = issued.filter(s => s.pool === pool && s.annotation === annotation)
        expect(run).not.toEqual([])
        const prepared = warmed.filter(s => s.pool === pool).map(s => s.name)
        expect(prepared).toEqual(expect.arrayContaining(run.map(s => s.name)))
      }
    }
  })

  it('warms the other pool when one cannot connect', async () => {
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {})
    onTestFinished(() => errorLog.mockRestore())
    const unreachable = createUnreachablePool()
    const statements = recordPreparedStatements()

    await warmNewsFeedConnections({
      read: { pool: unreachable, connections: 1 },
      write: oneConnectionPerPool().write,
    })

    expect(statements.take().map(s => s.annotation)).toContain('getPrivateUserByAny')
  })

  it('gives up on a connection that does not arrive within the time limit', async () => {
    const stalled = { connect: () => new Promise(() => {}) } as unknown as typeof readPool

    await expect(
      warmNewsFeedConnections({
        read: { pool: stalled, connections: 1 },
        write: { pool: stalled, connections: 1 },
        budgetMs: 50,
      }),
    ).resolves.toBeUndefined()
  })
})
