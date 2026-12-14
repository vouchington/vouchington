import { randomInt, randomUUID } from 'node:crypto'
import {
  createTestUser,
  insertTestCommunity,
  insertTestPost,
  insertTestPostClearanceChange,
  insertTestTopic,
} from '@voucha/test-helpers'
import { insertTestCommunityPostReview } from '@voucha/test-helpers/entities/community-post-reviews'
import {
  insertCommunityReviewChangesForRetention,
  insertPostRevisionsForRetention,
  insertTopicRevisionsForRetention,
} from '@voucha/test-helpers/content-history-retention'
import { v7 as uuidv7 } from 'uuid'
import {
  acquireHistoryRetentionSweepTestLock,
  readRemainingHistoryIds,
  restoreHistoryCursorForTest,
  snapshotHistoryCursorForTest,
} from '@voucha/test-helpers/history-retention-reads'
import { cleanupHistoryFixtureIds } from '@voucha/test-helpers/history-retention-cleanup'
import { runBeforePostgresStatementForTest } from '@voucha/test-helpers/injected-failures'
import { describe, expect, it, onTestFinished } from 'vitest'
import type { ContentHistoryKind } from '../cleanup-content-history-candidates.mts'
import { runDataRetentionCleanup } from '../cleanup.mts'

async function prepareSweep() {
  const lock = await acquireHistoryRetentionSweepTestLock()
  onTestFinished(() => lock.release())
  const year = randomInt(3000, 9000)
  const start = Date.UTC(year, 0, 1, 0, 0, 0, randomInt(900))
  const run = (kinds: ContentHistoryKind[], month = 0) =>
    runDataRetentionCleanup(
      { batchSize: 1, maxBatches: 1 },
      {
        families: ['histories'],
        histories: {
          kinds,
          now: new Date(Date.UTC(year + 7, month, 1)),
          lowerBoundDate: new Date(start),
          upperBoundDate: new Date(start + 3),
          persistentCursorForTest: true,
        },
      },
    )
  return { run, start }
}

async function prepareFamily(kind: ContentHistoryKind, start: number) {
  const prior = await snapshotHistoryCursorForTest(kind)
  onTestFinished(() => restoreHistoryCursorForTest(kind, prior))
  await restoreHistoryCursorForTest(kind, null)
  let ids: string[] = []
  onTestFinished(() => cleanupHistoryFixtureIds(kind, ids))
  const insert = await contentWriter(kind)
  async function add(offset: number) {
    const id = await insert(new Date(start + offset))
    ids = [...ids, id]
    return id
  }
  const first = await add(1)
  const second = await add(2)
  return {
    first,
    second,
    backfill: () => add(0),
    remaining: () => readRemainingHistoryIds(kind, ids),
  }
}

async function contentWriter(kind: ContentHistoryKind) {
  const user = await createTestUser()
  const suffix = randomUUID()
  if (kind === 'topic_revisions') {
    const topic = await insertTestTopic({ name: suffix, slug: suffix, createdById: user.id })
    return async (at: Date) => {
      const id = uuidv7({ msecs: at.getTime() })
      await insertTopicRevisionsForRetention(topic, [id])
      return id
    }
  }
  const postId = await insertTestPost({
    title: 'Monthly cursor',
    slug: suffix,
    markdown: 'Monthly retention',
    createdById: user.id,
  })
  if (kind === 'post_clearance_changes') {
    return async (occurredAt: Date) =>
      (await insertTestPostClearanceChange({ postId, status: 'approved', occurredAt })).id
  }
  if (kind === 'community_post_review_changes') {
    const community = await insertTestCommunity({ createdById: user.id })
    await insertTestCommunityPostReview({ communityId: community.id, postId })
    return async (at: Date) => {
      const id = uuidv7({ msecs: at.getTime() })
      await insertCommunityReviewChangesForRetention(community.id, postId, [id])
      return id
    }
  }
  return async (at: Date) => {
    const id = uuidv7({ msecs: at.getTime() })
    await insertPostRevisionsForRetention(postId, [id])
    return id
  }
}

describe('monthly content history cursors', () => {
  it.each([
    'post_revisions',
    'topic_revisions',
    'post_clearance_changes',
    'community_post_review_changes',
  ] as const)('resumes %s and revisits earlier rows only next month', async kind => {
    const { run, start } = await prepareSweep()
    const family = await prepareFamily(kind, start)
    expect((await run([kind])).histories[kind]).toEqual({ scanned: 1, changed: 1, hasMore: true })
    expect(await snapshotHistoryCursorForTest(kind)).toMatchObject({
      cursor_id: family.first,
      is_sweep_complete: false,
    })
    const earlier = await family.backfill()
    expect((await run([kind])).histories[kind]).toEqual({ scanned: 1, changed: 1, hasMore: false })
    expect(await family.remaining()).toEqual([earlier])
    expect((await run([kind])).histories[kind].scanned).toBe(0)
    expect((await run([kind], 1)).histories[kind].changed).toBe(1)
    expect(await family.remaining()).toEqual([])
  })

  it('rolls back a failed post page, advances topics and retries after the committed post cursor', async () => {
    const { run, start } = await prepareSweep()
    const posts = await prepareFamily('post_revisions', start)
    const topics = await prepareFamily('topic_revisions', start)
    await run(['post_revisions'])
    const checkpoint = await snapshotHistoryCursorForTest('post_revisions')
    expect(checkpoint).toMatchObject({ cursor_id: posts.first, is_sweep_complete: false })
    const earlier = await posts.backfill()
    const failure = new Error('Post checkpoint failed')
    onTestFinished(
      runBeforePostgresStatementForTest('checkpointHistoryRetentionCursor', () =>
        Promise.reject(failure),
      ),
    )
    await expect(run(['post_revisions', 'topic_revisions'])).rejects.toMatchObject({
      cause: failure,
    })
    expect(await snapshotHistoryCursorForTest('post_revisions')).toEqual(checkpoint)
    expect(await posts.remaining()).toEqual([earlier, posts.second])
    expect(await snapshotHistoryCursorForTest('topic_revisions')).toMatchObject({
      cursor_id: topics.first,
    })
    expect(await topics.remaining()).toEqual([topics.second])
    expect((await run(['post_revisions'])).histories.post_revisions.changed).toBe(1)
    expect(await posts.remaining()).toEqual([earlier])
  })
})
