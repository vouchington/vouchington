import { createTestUser } from '@voucha/test-helpers'
import { bloomValkeyClient } from '@data-stores/valkey'
import { getBookmarkBloomFilter, getBookmarkBloomRebuildTokenKey } from './bloom-filter-utils.mts'
import { sentryCaptureExceptionMock } from '../../test-helpers/vitest.setup.sentry-mock.mts'
import { randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import {
  getUserBookmarkRelationsForEntityType,
  backfillUserBookmarkBloomFilter,
  deleteUserBookmarkBloomFilter,
} from './bloom-filter.mts'
import {
  checkBookmarkBloomCandidatesByRelations,
  invokeBookmarkBloomCandidateChunks,
} from './bloom-filter-candidates.mts'

type BookmarkBloomCandidateChunk = Parameters<typeof invokeBookmarkBloomCandidateChunks>[0][number]

describe('bookmark bloom filter candidate chunks', () => {
  it('invokes chunks sequentially while preserving result order', async () => {
    const chunks: BookmarkBloomCandidateChunk[] = [
      { itemCount: 1, lookupItems: ['follow:a'] },
      { itemCount: 1, lookupItems: ['follow:b'] },
      { itemCount: 1, lookupItems: ['follow:c'] },
    ]
    const started: string[] = []
    const finished: string[] = []
    let inFlight = 0
    let maxInFlight = 0

    const results = await invokeBookmarkBloomCandidateChunks(chunks, async chunk => {
      inFlight += 1
      maxInFlight = Math.max(maxInFlight, inFlight)
      started.push(chunk.lookupItems[0]!)
      await Promise.resolve()
      finished.push(chunk.lookupItems[0]!)
      inFlight -= 1
      return `result:${chunk.lookupItems[0]}`
    })

    expect(maxInFlight).toBe(1)
    expect(started).toEqual(['follow:a', 'follow:b', 'follow:c'])
    expect(finished).toEqual(['follow:a', 'follow:b', 'follow:c'])
    expect(results).toEqual(['result:follow:a', 'result:follow:b', 'result:follow:c'])
  })

  it('returns unready relation results through the production chunk path', async () => {
    const topicFollowRelation = getUserBookmarkRelationsForEntityType('topic').find(
      relation => relation.predicate === 'follow',
    )
    if (!topicFollowRelation) throw new Error('Missing user->follow->topic relation metadata')

    const result = await checkBookmarkBloomCandidatesByRelations(
      randomUUID(),
      [topicFollowRelation.table_name],
      ['missing-topic-id'],
    )

    expect(result[topicFollowRelation.table_name]).toEqual({ ready: false, results: [null] })
  })
})

describe('bookmark candidate errors in an owned filter', () => {
  it('reports a real WRONGTYPE error and falls back without affecting another user', async () => {
    const user = await createTestUser()
    const other = await createTestUser()
    const relation = getUserBookmarkRelationsForEntityType('topic').find(
      r => r.predicate === 'follow',
    )!
    const objectId = crypto.randomUUID()
    try {
      await backfillUserBookmarkBloomFilter(user.id)
      await backfillUserBookmarkBloomFilter(other.id)
      const initial = await checkBookmarkBloomCandidatesByRelations(
        user.id,
        [relation.table_name],
        [objectId],
      )
      expect(initial[relation.table_name]).toEqual({ ready: true, results: [expect.any(Boolean)] })
      const otherInitial = await checkBookmarkBloomCandidatesByRelations(
        other.id,
        [relation.table_name],
        [objectId],
      )
      expect(otherInitial[relation.table_name]).toEqual({
        ready: true,
        results: [expect.any(Boolean)],
      })
      const before = sentryCaptureExceptionMock.mock.calls.length
      await bloomValkeyClient.set(getBookmarkBloomFilter(user.id).getKey(), 'owned-wrong-type')

      await expect(
        checkBookmarkBloomCandidatesByRelations(user.id, [relation.table_name], [objectId]),
      ).resolves.toEqual({
        [relation.table_name]: { ready: false, results: [null] },
      })
      const reported = sentryCaptureExceptionMock.mock.calls.slice(before).map(([err]) => err)
      expect(reported.some(err => err instanceof Error && /WRONGTYPE/i.test(err.message))).toBe(
        true,
      )
      await expect(
        checkBookmarkBloomCandidatesByRelations(other.id, [relation.table_name], [objectId]),
      ).resolves.toEqual(otherInitial)
    } finally {
      await Promise.all([
        deleteUserBookmarkBloomFilter(user.id),
        deleteUserBookmarkBloomFilter(other.id),
      ])
    }
  })
})

describe('bookmark backfill ready markers', () => {
  // The publish defaults to the cache client, which is a different Valkey in production.
  it('publishes them on the Bloom client', async () => {
    const user = await createTestUser()
    const script = vi.spyOn(bloomValkeyClient, 'invokeScript')
    try {
      await backfillUserBookmarkBloomFilter(user.id)

      expect(script.mock.calls.map(([, options]) => options?.keys?.[0])).toContain(
        getBookmarkBloomRebuildTokenKey(user.id),
      )
    } finally {
      script.mockRestore()
      await deleteUserBookmarkBloomFilter(user.id)
    }
  })
})
