import { randomBytes, randomUUID } from 'node:crypto'
import { describe, expect, it, onTestFinished } from 'vitest'
import { v7 } from 'uuid'
import {
  acquirePostModerationLedgerRetentionTestLock,
  beginTransaction,
  createTestUser,
  insertTestPost,
  insertTestPostModerationVersionAt,
} from '@voucha/test-helpers'
import type { QueryInput, QueryValues } from '@data-stores/psql/types'
import { lockTestPostRow } from '@voucha/test-helpers/publication-test-queries'
import { holdTestRetentionPostHash } from '@voucha/test-helpers/moderation-retention-race'
import { createTestPostgresLockWaiter } from '@voucha/test-helpers/postgres-lock-waiter'
import {
  getTestPostModerationPostWork,
  getTestPostModerationVersionMarkers,
  setTestPostModerationRetentionHash,
} from '@voucha/test-helpers/post-moderation-retention-progress'
import { createIsolatedRetentionWindow } from '@voucha/test-helpers/retention-window'
import { POST_MODERATION_POLICY_REVISION as revision } from '@voucha/types/entities/post-moderation'
import { reconsiderChangedPostModerationPost } from './cleanup-post-moderation-ledger-hash-work.mts'
import { cleanupPostModerationLedger } from './cleanup-post-moderation-ledger.mts'

describe('post moderation dirty-hash retention', () => {
  it.each(['current', 'superseded'] as const)(
    'keeps the concurrent edit queued while reconsidering a %s version',
    async state => {
      const lock = await acquirePostModerationLedgerRetentionTestLock()
      onTestFinished(() => lock.release())
      const { now, at, lowerBoundDate } = createIsolatedRetentionWindow()
      const user = await createTestUser()
      const postId = await insertTestPost({
        createdById: user.id,
        title: 'Moderation hash retention race',
        slug: `moderation-hash-retention-${randomUUID()}`,
        markdown: 'body',
        clearanceStatus: 'pending',
      })
      const oldHash = randomBytes(32)
      const successorHash = randomBytes(32)
      const oldId = v7({ msecs: at(95).getTime() })
      const successorId = v7({ msecs: at(91).getTime() })
      await setTestPostModerationRetentionHash(postId, oldHash)
      await insertTestPostModerationVersionAt({
        id: oldId,
        postId,
        contentSha256: oldHash,
        policyRevision: revision,
      })
      await insertTestPostModerationVersionAt({
        id: successorId,
        postId,
        contentSha256: successorHash,
        policyRevision: revision,
      })
      await cleanupPostModerationLedger({
        now,
        lowerBoundDate,
        retentionDays: 90,
        batchSize: 2,
        maxBatches: 1,
        kinds: ['superseded_versions'],
      })
      const dormant = await getTestPostModerationVersionMarkers(oldId)
      expect(dormant).toMatchObject({
        dueAt: null,
        hashBlockedAt: expect.any(Date),
      })

      // A superseded version needs both markers changed, which used to take a second FK lock.
      if (state === 'superseded') await setTestPostModerationRetentionHash(postId, randomBytes(32))
      await using first = await beginTransaction()
      await using writer = await createTestPostgresLockWaiter({
        holder: first,
        lock: { kind: 'transaction' },
        selected: {
          marker: '/* setTestPostModerationRetentionHash */',
          binding: { index: 1, value: postId },
        },
      })
      if (state === 'superseded') await lockTestPostRow(writer.query, postId)
      else await holdTestRetentionPostHash(postId, writer.query)

      let change: Promise<void> | undefined
      async function editAfterWorkRead<Row extends object>(
        input: QueryInput,
        values?: QueryValues,
      ) {
        const result = await first<Row>(input, values)
        if (
          typeof input === 'string' &&
          input.startsWith('/* lockChangedPostModerationRetentionWork */')
        ) {
          change = setTestPostModerationRetentionHash(postId, successorHash, writer.query)
          await writer.waitForLock(change)
        }
        return result
      }
      expect(
        await reconsiderChangedPostModerationPost(editAfterWorkRead, 2, revision, [postId]),
      ).toMatchObject({
        processed: true,
      })
      expect(change).toBeDefined()
      expect(await getTestPostModerationPostWork(postId, first)).toBeNull()
      await first.commit()
      await change
      await writer.query.commit()
      expect(await getTestPostModerationPostWork(postId)).not.toBeNull()
      expect(await getTestPostModerationVersionMarkers(oldId)).toMatchObject({
        dueAt: state === 'current' ? null : at(91),
        hashBlockedAt: state === 'current' ? dormant?.hashBlockedAt : null,
      })

      await using next = await beginTransaction()
      expect(await reconsiderChangedPostModerationPost(next, 2, revision, [postId])).toEqual({
        processed: true,
        hasMore: false,
      })
      await next.commit()
      expect((await getTestPostModerationVersionMarkers(oldId))?.dueAt).toEqual(at(91))
      expect(await getTestPostModerationPostWork(postId)).toBeNull()
    },
  )
})
