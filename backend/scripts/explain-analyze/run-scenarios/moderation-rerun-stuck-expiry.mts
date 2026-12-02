import assert from 'node:assert/strict'
import type { TransactionQuery } from '@data-stores/psql'
import { getMinUuidv7ForDate } from '@modules/utils'
import { expireStuckAppealResolutionRunPage } from '@services/moderation-appeals/expire-stuck-runs'
import { registerScenarioContract } from '../plan-expectations.mts'
import { captureRerunMutation } from './moderation-rerun-replay.mts'
import { seedUuidAtTimestamp } from '../seed-data/common.mts'

const COHORT_SIZE = 1_000
const PAGE_SIZE = 10

/** Old active runs beside as many old finished runs: the partial index must skip the finished. */
export async function runStuckAppealExpiryScenario(
  transaction: TransactionQuery,
  appealId: string,
): Promise<void> {
  const stuckTimestamp = new Date('2001-04-01T00:00:00.000Z').getTime()
  // Finished runs sort first, so only the partial index keeps the page from walking past them.
  const finishedTimestamp = new Date('2001-03-15T00:00:00.000Z').getTime()
  const stuckIds = Array.from({ length: COHORT_SIZE }, (_, index) =>
    seedUuidAtTimestamp(stuckTimestamp, 14_000_000 + index),
  )
  const finishedIds = Array.from({ length: COHORT_SIZE }, (_, index) =>
    seedUuidAtTimestamp(finishedTimestamp, 15_000_000 + index),
  )
  await transaction(
    `/* seedStuckAppealExpiry */
     INSERT INTO moderation_appeal_resolution_runs (id, moderation_appeal_id, expired_at)
     SELECT owned.id, $2::uuid, CASE WHEN owned.id = ANY($3::uuid[]) THEN now() END
     FROM unnest($1::uuid[]) AS owned(id)`,
    [[...stuckIds, ...finishedIds], appealId, finishedIds],
  )
  await transaction('/* seedStuckAppealExpiry:analyze */ ANALYZE moderation_appeal_resolution_runs')
  registerScenarioContract('appeal-stuck-run-expiry', {
    seededRows: { moderation_appeal_resolution_runs: COHORT_SIZE * 2 },
    expectations: [
      { kind: 'queryBinds', token: 'LIMIT' },
      { kind: 'maxProcessedRows', relation: 'moderation_appeal_resolution_runs', max: 30 },
    ],
    forbidSequentialScans: ['moderation_appeal_resolution_runs'],
  })
  const cutoffId = getMinUuidv7ForDate(new Date('2001-06-01T00:00:00.000Z'))
  await captureRerunMutation(
    transaction,
    'appeal-stuck-run-expiry',
    async () => {
      assert.equal(
        await expireStuckAppealResolutionRunPage(cutoffId, PAGE_SIZE, undefined, {
          query: transaction,
        }),
        PAGE_SIZE,
      )
    },
    'listStuckAppealResolutionRuns',
  )
}
