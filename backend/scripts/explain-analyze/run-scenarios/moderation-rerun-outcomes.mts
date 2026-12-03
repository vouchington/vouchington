import assert from 'node:assert/strict'
import { beginTransaction, write } from '@data-stores/psql'
import { getReportJudgementRunResult } from '@services/moderation-reports/judgement-by-id'
import { insertReportJudgement } from '@services/moderation-reports/judgements'
import {
  createReportJudgementRun,
  getReportJudgementRunStatus,
  markReportJudgementRunExpired,
  markReportJudgementRunFailed,
  markReportJudgementRunsFailed,
} from '@services/moderation-reports/rerun-outcomes'
import { runAppealScenarios } from './moderation-rerun-appeals.mts'
import { runModerationRerunRetentionScenarios } from './moderation-rerun-retention.mts'
import { runReviewDisputeRetentionScenario } from './review-dispute-retention.mts'
import { runStuckAppealExpiryScenario } from './moderation-rerun-stuck-expiry.mts'
import { runStuckReportExpiryScenario } from './moderation-rerun-stuck-report-expiry.mts'
import { registerModerationRerunScenario as register } from './moderation-rerun-contract.mts'
import { runAndCapture } from '../run-support.mts'
import { captureRerunMutation } from './moderation-rerun-replay.mts'
import { withRolledBackCapture } from './rollback-capture.mts'
import { seedUuid } from '../seed-data/common.mts'
import { seedModerationRerunOutcomes } from '../seed-data/moderation-rerun-outcomes.mts'

export async function runModerationRerunOutcomeScenarios(): Promise<void> {
  try {
    await using transaction = await beginTransaction()
    const { reportId, appealId } = await seedModerationRerunOutcomes(transaction)
    const options = { query: transaction }
    register('report-rerun-admission')
    let successfulReportRunId = ''
    await runAndCapture(
      'report-rerun-admission',
      async () => {
        successfulReportRunId = await createReportJudgementRun(reportId, options)
      },
      undefined,
      'createReportJudgementRun',
      { transaction },
    )
    assert(successfulReportRunId)

    register('report-rerun-status')
    await runAndCapture(
      'report-rerun-status',
      async () => {
        assert.equal(
          await getReportJudgementRunStatus(reportId, successfulReportRunId, options),
          'active',
        )
      },
      undefined,
      'getReportJudgementRunStatus',
      { transaction },
    )
    register('report-rerun-result')
    await runAndCapture(
      'report-rerun-result',
      async () => {
        assert.deepEqual(
          await getReportJudgementRunResult(reportId, successfulReportRunId, options),
          {
            run_id: successfulReportRunId,
            status: 'active',
            judgement_id: null,
          },
        )
      },
      undefined,
      'getReportJudgementRunResult',
      { transaction },
    )

    const saveJudgement = () =>
      insertReportJudgement(
        {
          entityType: 'post',
          entityId: seedUuid(20, '05'),
          triggeringReportId: reportId,
          rerunById: seedUuid(0, '01'),
          runId: successfulReportRunId,
          recommendedAction: 'no_action',
          publicResponse: 'No action',
          internalResponse: 'EXPLAIN fixture',
          model: 'explain-fixture',
        },
        options,
      )
    for (const [id, queryName] of [
      ['report-rerun-success-insert', 'insertReportJudgement'],
      ['report-rerun-success-complete', 'insertReportJudgement:completeRun'],
    ] as const) {
      register(id)
      await captureRerunMutation(transaction, id, saveJudgement, queryName)
    }

    const failedReportRunId = await createReportJudgementRun(reportId, options)
    register('report-rerun-failed')
    await captureRerunMutation(
      transaction,
      'report-rerun-failed',
      async () => {
        await markReportJudgementRunFailed(reportId, failedReportRunId, options)
        assert.equal(
          await getReportJudgementRunStatus(reportId, failedReportRunId, options),
          'failed',
        )
      },
      'markReportJudgementRunsFailed',
    )
    for (const batchSize of [10, 30] as const) {
      const batchRunIds: string[] = []
      for (let i = 0; i < batchSize; i++) {
        batchRunIds.push(await createReportJudgementRun(reportId, options))
      }
      const scenarioId = `report-rerun-failed-batch-${batchSize}` as const
      register(scenarioId, batchSize * 2)
      await captureRerunMutation(
        transaction,
        scenarioId,
        async () => {
          assert.equal(
            await markReportJudgementRunsFailed(
              batchRunIds.map(runId => ({ reportId, runId })),
              options,
            ),
            batchSize,
          )
        },
        'markReportJudgementRunsFailed',
      )
    }
    const expiredReportRunId = await createReportJudgementRun(reportId, options)
    register('report-rerun-expired')
    await captureRerunMutation(
      transaction,
      'report-rerun-expired',
      async () => {
        await markReportJudgementRunExpired(reportId, expiredReportRunId, options)
        assert.equal(
          await getReportJudgementRunStatus(reportId, expiredReportRunId, options),
          'expired',
        )
      },
      'markReportJudgementRunExpired',
    )

    await runAppealScenarios(transaction, appealId)
    await withRolledBackCapture(transaction, () =>
      runModerationRerunRetentionScenarios(transaction, reportId, appealId),
    )
    await runReviewDisputeRetentionScenario()
    await withRolledBackCapture(transaction, () =>
      runStuckAppealExpiryScenario(transaction, appealId),
    )
    await withRolledBackCapture(transaction, () =>
      runStuckReportExpiryScenario(transaction, reportId),
    )
  } finally {
    // Later fixtures share these tables. Remove dead cohort tuples and refresh physical estimates.
    await write(
      '/* vacuumAfterModerationRerunOutcomes */ VACUUM (ANALYZE) moderation_report_judgements, moderation_report_judgement_runs, moderation_appeal_resolution_runs',
    )
  }
}
