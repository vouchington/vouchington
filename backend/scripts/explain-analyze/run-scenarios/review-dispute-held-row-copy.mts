import { buildMonthlyPartitionName } from '@vouchington/postgres/partitions'
import {
  legalHoldSources,
  protectedRowsSelectSql,
} from '@data-stores/psql/migration-runner/held-row-sources'
import { reviewDisputeHistoryDropPolicy } from '@data-stores/psql/config-driven/utils/resolve-partition-drop-policies'
import assert from 'node:assert/strict'
import { read, write } from '@data-stores/psql'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'

const COHORT_SIZE = 1_000
const LIFECYCLE_HISTORY = 'review_dispute_lifecycle_changes'

const HELD_ROW_COPY_CAP = 5_000

/** The rebuild's held-row copy reads the current partition for rows a hold protects, capped. */
export async function captureHeldRowCopy(disputeId: string): Promise<void> {
  const { rows: disputes } = await read<{ disputant_user_id: string }>(
    '/* seedHeldRowCopy:disputant */ SELECT disputant_user_id FROM review_disputes WHERE id = $1::uuid',
    [disputeId],
  )
  const disputant = disputes[0]!.disputant_user_id
  const { rows: holds } = await write<{ id: string }>(
    `/* seedHeldRowCopy:hold */
     INSERT INTO user_legal_preservation_holds (account_user_id, placed_by_id, reference_ciphertext)
     VALUES ($1::uuid, $1::uuid, 'EXPLAIN held-row copy') RETURNING id`,
    [disputant],
  )
  try {
    const now = new Date()
    const partition = buildMonthlyPartitionName(
      LIFECYCLE_HISTORY,
      now.getUTCFullYear(),
      now.getUTCMonth() + 1,
    )
    const { rows: columns } = await read<{ name: string }>(
      `/* seedHeldRowCopy:columns */
       SELECT attname::text AS name FROM pg_attribute
       WHERE attrelid = $1::regclass AND attnum > 0 AND NOT attisdropped AND attgenerated = ''
       ORDER BY attnum`,
      [LIFECYCLE_HISTORY],
    )
    const text = `/* copyHeldReviewDisputeHistoryRows */ ${protectedRowsSelectSql(
      partition,
      columns.map(column => column.name),
      legalHoldSources(LIFECYCLE_HISTORY, reviewDisputeHistoryDropPolicy(36)),
    )}`
    const scenario = 'review-dispute-held-row-copy'
    registerScenarioContract(scenario, {
      seededRows: { [LIFECYCLE_HISTORY]: COHORT_SIZE },
      crossPartition: {
        [LIFECYCLE_HISTORY]: 'The held-row copy reads one child; the planner names the parent.',
      },
      expectations: [
        { kind: 'queryBinds', token: 'LIMIT' },
        { kind: 'maxProcessedRows', relation: LIFECYCLE_HISTORY, max: 12 * COHORT_SIZE },
      ],
    })
    await runAndCapture(
      scenario,
      async () => {
        const { rows } = await read<{ id: string }>(text, [HELD_ROW_COPY_CAP + 1])
        assert.ok(rows.length > COHORT_SIZE)
        assert.ok(rows.length <= HELD_ROW_COPY_CAP)
      },
      undefined,
      'copyHeldReviewDisputeHistoryRows',
    )
  } finally {
    await write(
      `/* cleanupHeldRowCopy:hold */
       UPDATE user_legal_preservation_holds
       SET released_at = now(), released_by_id = placed_by_id WHERE id = $1::uuid`,
      [holds[0]!.id],
    )
  }
}
