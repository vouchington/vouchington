import * as psql from '@data-stores/psql'
import { getMinUuidv7ForDate } from '@modules/utils'
import { describe, expect, it, vi } from 'vitest'
import {
  cleanupOldModerationQueueClaims,
  cleanupOldModerationMediaReveals,
} from './cleanup-moderation-operations.mts'

const now = new Date('2026-01-10')
const lower = new Date('2026-01-01')
const lowerId = getMinUuidv7ForDate(lower)

describe.each([
  [
    cleanupOldModerationQueueClaims,
    'moderation_queue_claims',
    'claimed_at',
    'moderation_queue_claim_cleanup_cursors',
    'cursor_claim_id',
    new Date('2026-01-09'),
  ],
  [
    cleanupOldModerationMediaReveals,
    'moderation_media_reveals',
    'revealed_at',
    'moderation_media_reveal_cleanup_cursors',
    'cursor_reveal_id',
    new Date('2026-01-03'),
  ],
] as const)('%s cleanup SQL', (cleanup, table, activity, cursors, column, cutoff) => {
  const cutoffId = getMinUuidv7ForDate(cutoff)
  it.each([
    [null, undefined, 'id < $1::uuid', '$2', [cutoffId, 2]],
    ['after', undefined, 'id < $1::uuid AND id > $2::uuid', '$3', [cutoffId, 'after', 2]],
    [null, lower, 'id < $1::uuid AND id >= $2::uuid', '$3', [cutoffId, lowerId, 2]],
    [
      'after',
      lower,
      'id < $1::uuid AND id > $2::uuid AND id >= $3::uuid',
      '$4',
      [cutoffId, 'after', lowerId, 2],
    ],
  ] as const)(
    'reads and checkpoints %s with lower bound %s',
    async (cursor, lowerBoundDate, range, limit, binds) => {
      const query = Object.assign(
        vi
          .fn<
            (
              text: string,
              values?: readonly unknown[],
            ) => Promise<{ rows: unknown[]; rowCount?: number }>
          >()
          .mockResolvedValueOnce({ rows: [] })
          .mockResolvedValueOnce({ rows: [{ cursor_id: cursor }] })
          .mockResolvedValueOnce({ rows: [{ id: 'first' }, { id: 'extra' }] })
          .mockResolvedValue({ rows: [], rowCount: 1 }),
        {
          commit: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
          [Symbol.asyncDispose]: async () => {},
        },
      )
      using transaction = vi
        .spyOn(psql, 'beginTransaction')
        .mockResolvedValue(query as unknown as Awaited<ReturnType<typeof psql.beginTransaction>>)
      await cleanup({ now, lowerBoundDate, batchSize: 1, maxBatches: 1 })
      expect(transaction).toHaveBeenCalledOnce()
      expect(query.mock.calls).toEqual([
        [
          `/* ensureModerationOperationCleanupCursor */
     INSERT INTO ${cursors} (is_singleton) VALUES (TRUE) ON CONFLICT DO NOTHING`,
        ],
        [
          `/* readModerationOperationCleanupCursor */
     SELECT ${column} AS cursor_id, sweep_cutoff_at FROM ${cursors}
     WHERE is_singleton`,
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
          [['first'], cutoff],
        ],
        [
          `/* checkpointModerationOperationCleanup */
     UPDATE ${cursors}
     SET ${column} = $1::uuid, sweep_cutoff_at = $2::timestamptz
     WHERE is_singleton`,
          ['first', cutoff],
        ],
      ])
      expect(query.commit).toHaveBeenCalledOnce()
    },
  )
})
