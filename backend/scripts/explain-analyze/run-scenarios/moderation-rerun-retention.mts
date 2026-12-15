import { reportRetention } from './moderation-rerun-contract.mts'
import assert from 'node:assert/strict'
import type { TransactionQuery } from '@data-stores/psql'
import { getMinUuidv7ForDate } from '@modules/utils'
import {
  cleanupAppealResolutionRuns,
  cleanupReportJudgementRuns,
} from '@services/data-retention/cleanup-ai-rerun-outcomes'
import { getRetentionCutoffDate } from '@services/data-retention/cleanup-options'
import { registerScenarioContract } from '../plan-expectations.mts'
import { captureRerunMutation } from './moderation-rerun-replay.mts'
import { seedUuidAtTimestamp } from '../seed-data/common.mts'

const COHORT_SIZE = 1_000
const PAGE_SIZE = 10
type RunRelation = 'moderation_report_judgement_runs' | 'moderation_appeal_resolution_runs'

export async function runModerationRerunRetentionScenarios(
  transaction: TransactionQuery,
  reportId: string,
  appealId: string,
): Promise<void> {
  const now = new Date('2001-07-01T00:00:00.000Z')
  const oldTimestamp = new Date('2001-03-01T00:00:00.000Z').getTime()
  const reportIds = Array.from({ length: COHORT_SIZE }, (_, index) =>
    seedUuidAtTimestamp(oldTimestamp, 12_000_000 + index),
  )
  const appealIds = Array.from({ length: COHORT_SIZE }, (_, index) =>
    seedUuidAtTimestamp(oldTimestamp, 13_000_000 + index),
  )
  await transaction(
    `/* seedModerationRerunRetention:reports */
     INSERT INTO moderation_report_judgement_runs (id, moderation_report_id)
     SELECT owned.id, $2::uuid FROM unnest($1::uuid[]) AS owned(id)`,
    [reportIds, reportId],
  )
  await transaction(
    `/* seedModerationRerunRetention:appeals */
     INSERT INTO moderation_appeal_resolution_runs (id, moderation_appeal_id, expired_at)
     SELECT owned.id, $2::uuid, now() FROM unnest($1::uuid[]) AS owned(id)`,
    [appealIds, appealId],
  )
  await transaction(
    '/* seedModerationRerunRetention:analyzeReports */ ANALYZE moderation_report_judgement_runs',
  )
  await transaction(
    '/* seedModerationRerunRetention:analyzeAppeals */ ANALYZE moderation_appeal_resolution_runs',
  )
  const cutoffId = getMinUuidv7ForDate(getRetentionCutoffDate(90, now))
  await assertOwnedEligibleRows(
    transaction,
    'moderation_report_judgement_runs',
    cutoffId,
    reportIds,
  )
  await assertOwnedEligibleRows(
    transaction,
    'moderation_appeal_resolution_runs',
    cutoffId,
    appealIds,
  )
  await runRetentionScenario(transaction, {
    id: 'report-rerun-retention',
    relation: 'moderation_report_judgement_runs',
    queryName: 'deleteOldReportJudgementRunBatch',
    now,
    cleanup: cleanupReportJudgementRuns,
  })
  await runRetentionScenario(transaction, {
    id: 'appeal-rerun-retention',
    relation: 'moderation_appeal_resolution_runs',
    queryName: 'deleteOldAppealResolutionRunBatch',
    now,
    cleanup: cleanupAppealResolutionRuns,
  })
}

async function assertOwnedEligibleRows(
  transaction: TransactionQuery,
  relation: RunRelation,
  cutoffId: string,
  ids: readonly string[],
): Promise<void> {
  const { rows } = await transaction<{ id: string }>(
    `/* assertModerationRerunRetentionOwnership */
     SELECT id FROM ${relation} WHERE id < $1::uuid ORDER BY id LIMIT ${COHORT_SIZE + 1}`,
    [cutoffId],
  )
  assert.deepEqual(
    rows.map(row => row.id),
    ids.toSorted(),
  )
}

async function runRetentionScenario(
  transaction: TransactionQuery,
  scenario: {
    id: 'report-rerun-retention' | 'appeal-rerun-retention'
    relation: RunRelation
    queryName: string
    now: Date
    cleanup: typeof cleanupReportJudgementRuns
  },
): Promise<void> {
  registerScenarioContract(scenario.id, {
    seededRows: { [scenario.relation]: COHORT_SIZE },
    expectations: [
      ...(scenario.relation === reportRetention.relation ? [reportRetention] : []),
      { kind: 'queryBinds', token: 'LIMIT' },
      { kind: 'maxProcessedRows', relation: scenario.relation, max: 30 },
    ],
    forbidSequentialScans: [scenario.relation],
  })
  await captureRerunMutation(
    transaction,
    scenario.id,
    async () => {
      const result = await scenario.cleanup({
        now: scenario.now,
        maxBatches: 1,
        batchSize: PAGE_SIZE,
        query: transaction,
      })
      assert.deepEqual(result, { deleted: PAGE_SIZE, hasMore: true })
    },
    scenario.queryName,
  )
}
