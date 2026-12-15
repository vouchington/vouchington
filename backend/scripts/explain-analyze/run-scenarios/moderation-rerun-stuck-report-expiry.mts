import { reportExpiry } from './moderation-rerun-contract.mts'
import assert from 'node:assert/strict'
import type { TransactionQuery } from '@data-stores/psql'
import { getMinUuidv7ForDate } from '@modules/utils'
import { expireStuckReportJudgementRunPage } from '@services/moderation-reports/expire-stuck-runs'
import { registerScenarioContract } from '../plan-expectations.mts'
import { captureRerunMutation } from './moderation-rerun-replay.mts'
import { seedUuidAtTimestamp } from '../seed-data/common.mts'

const COHORT_SIZE = 1_000
const PAGE_SIZE = 10

/** Old active runs beside as many old finished runs: the partial index must skip the finished. */
export async function runStuckReportExpiryScenario(
  transaction: TransactionQuery,
  reportId: string,
): Promise<void> {
  const stuckTimestamp = new Date('2001-04-01T00:00:00.000Z').getTime()
  // Finished runs sort first, so only the partial index keeps the page from walking past them.
  const finishedTimestamp = new Date('2001-03-15T00:00:00.000Z').getTime()
  const stuckIds = Array.from({ length: COHORT_SIZE }, (_, index) =>
    seedUuidAtTimestamp(stuckTimestamp, 16_000_000 + index),
  )
  const finishedIds = Array.from({ length: COHORT_SIZE }, (_, index) =>
    seedUuidAtTimestamp(finishedTimestamp, 17_000_000 + index),
  )
  await transaction(
    `/* seedStuckReportExpiry */
     INSERT INTO moderation_report_judgement_runs (id, moderation_report_id, expired_at)
     SELECT owned.id, $2::uuid, CASE WHEN owned.id = ANY($3::uuid[]) THEN now() END
     FROM unnest($1::uuid[]) AS owned(id)`,
    [[...stuckIds, ...finishedIds], reportId, finishedIds],
  )
  await transaction('/* seedStuckReportExpiry:analyze */ ANALYZE moderation_report_judgement_runs')
  registerScenarioContract('report-stuck-run-expiry', {
    seededRows: { moderation_report_judgement_runs: COHORT_SIZE * 2 },
    expectations: [
      reportExpiry,
      { kind: 'queryBinds', token: 'LIMIT' },
      { kind: 'maxProcessedRows', relation: 'moderation_report_judgement_runs', max: 30 },
    ],
    forbidSequentialScans: ['moderation_report_judgement_runs'],
  })
  const cutoffId = getMinUuidv7ForDate(new Date('2001-06-01T00:00:00.000Z'))
  await captureRerunMutation(
    transaction,
    'report-stuck-run-expiry',
    async () => {
      assert.equal(
        await expireStuckReportJudgementRunPage(cutoffId, PAGE_SIZE, undefined, {
          query: transaction,
        }),
        PAGE_SIZE,
      )
    },
    'listStuckReportJudgementRuns',
  )
}
