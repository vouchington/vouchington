import { v7 as uuidv7 } from 'uuid'
import { captureScopedTestQueries } from '@voucha/test-helpers/query-capture'
import {
  acquireModerationOperationRetentionTestLock,
  setTestModerationRetentionCursor,
  deleteTestModerationRetentionRows,
  insertTestModerationRetentionClaim,
  insertTestModerationRetentionReveal,
  createTestUser,
  insertTestCommunity,
  insertTestPost,
} from '@voucha/test-helpers'
import { getMinUuidv7ForDate } from '@modules/utils'
import { describe, expect, it, onTestFinished } from 'vitest'
import {
  cleanupOldModerationQueueClaims,
  cleanupOldModerationMediaReveals,
} from './cleanup-moderation-operations.mts'

// Keep even the unbounded first page ahead of ordinary shared database fixtures.
const lower = new Date(0)
const after = getMinUuidv7ForDate(new Date(1))
const cutoff = new Date(4)
const lowerId = getMinUuidv7ForDate(lower)

describe.each([
  [
    cleanupOldModerationQueueClaims,
    'moderation_queue_claims',
    'claimed_at',
    'moderation_queue_claim_cleanup_cursors',
    'cursor_claim_id',
    'claim',
    1,
  ],
  [
    cleanupOldModerationMediaReveals,
    'moderation_media_reveals',
    'revealed_at',
    'moderation_media_reveal_cleanup_cursors',
    'cursor_reveal_id',
    'reveal',
    7,
  ],
] as const)('%# cleanup SQL', (cleanup, table, activity, cursors, column, kind, days) => {
  const cutoffId = getMinUuidv7ForDate(cutoff)
  it.each([
    [null, undefined, 'id < $1::uuid', '$2', [cutoffId, 2]],
    [after, undefined, 'id < $1::uuid AND id > $2::uuid', '$3', [cutoffId, after, 2]],
    [null, lower, 'id < $1::uuid AND id >= $2::uuid', '$3', [cutoffId, lowerId, 2]],
    [
      after,
      lower,
      'id < $1::uuid AND id > $2::uuid AND id >= $3::uuid',
      '$4',
      [cutoffId, after, lowerId, 2],
    ],
  ] as const)(
    'reads and checkpoints %s with lower bound %s',
    async (cursor, lowerBoundDate, range, limit, binds) => {
      const lock = await acquireModerationOperationRetentionTestLock()
      onTestFinished(() => lock.release())
      const first = uuidv7({ msecs: 2 })
      const extra = uuidv7({ msecs: 3 })
      const ids = [first, extra]
      onTestFinished(() => deleteTestModerationRetentionRows(kind, ids))
      onTestFinished(() => setTestModerationRetentionCursor(kind, null, null))
      if (kind === 'claim') {
        const user = await createTestUser()
        const community = await insertTestCommunity({ createdById: user.id })
        await Promise.all(
          ids.map(async id => {
            const postId = await insertTestPost({
              createdById: user.id,
              slug: `retention-${id}`,
              title: 'Claim',
              markdown: 'body',
            })
            await insertTestModerationRetentionClaim({
              id,
              communityId: community.id,
              postId,
              claimedById: user.id,
              claimedAt: lower,
            })
          }),
        )
      } else {
        await Promise.all(
          ids.map(id => insertTestModerationRetentionReveal({ id, revealedAt: lower })),
        )
      }
      await setTestModerationRetentionCursor(kind, cursor, cursor ? cutoff : null)
      const now = new Date(days * 86_400_000 + (cursor ? 5 : 4))
      const queries = await captureScopedTestQueries(() =>
        cleanup({ now, lowerBoundDate, batchSize: 1, maxBatches: 1 }),
      )
      expect(queries.map(({ text, values }) => [text, values])).toEqual([
        [
          `/* ensureModerationOperationCleanupCursor */
     INSERT INTO ${cursors} (is_singleton) VALUES (TRUE) ON CONFLICT DO NOTHING`,
          [],
        ],
        [
          `/* readModerationOperationCleanupCursor */
     SELECT ${column} AS cursor_id, sweep_cutoff_at FROM ${cursors}
     WHERE is_singleton`,
          [],
        ],
        [
          `/* listModerationOperationCleanupCandidates */
     SELECT id FROM ${table} WHERE ${range}
     ORDER BY id LIMIT ${limit}`,
          binds,
        ],
        [
          `/* deleteOldModerationOperationPage */
     DELETE FROM ${table}
     WHERE id = ANY($1::uuid[]) AND ${activity} < $2::timestamptz`,
          [[first], cutoff],
        ],
        [
          `/* checkpointModerationOperationCleanup */
     UPDATE ${cursors}
     SET ${column} = $1::uuid, sweep_cutoff_at = $2::timestamptz
     WHERE is_singleton`,
          [first, cutoff],
        ],
      ])
    },
  )
})
