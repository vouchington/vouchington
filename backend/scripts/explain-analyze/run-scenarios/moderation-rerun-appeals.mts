import assert from 'node:assert/strict'
import type { TransactionQuery } from '@data-stores/psql'
import { createModerationAppealDraft } from '@services/moderation-appeals/create-appeal-draft'
import {
  claimAppealResolutionRun,
  createAppealResolutionRun,
  getAppealResolutionRunOutcome,
  getAppealResolutionRunStatus,
  markAppealResolutionRunExpired,
  markAppealResolutionRunFailed,
  markAppealResolutionRunsFailed,
} from '@services/moderation-appeals/rerun-outcomes'
import { registerScenarioContract } from '../plan-expectations.mts'
import { registerModerationRerunScenario as register } from './moderation-rerun-contract.mts'
import { runAndCapture } from '../run-support.mts'
import { captureRerunMutation } from './moderation-rerun-replay.mts'

export async function runAppealScenarios(
  transaction: TransactionQuery,
  appealId: string,
): Promise<void> {
  const options = { query: transaction }
  register('appeal-rerun-admission')
  await captureRerunMutation(
    transaction,
    'appeal-rerun-admission',
    () => createAppealResolutionRun(transaction, appealId),
    'createAppealResolutionRun',
  )

  const runId = await createAppealResolutionRun(transaction, appealId)
  register('appeal-rerun-claim')
  await runAndCapture(
    'appeal-rerun-claim',
    async () => {
      assert.equal(await claimAppealResolutionRun(appealId, runId, options), true)
    },
    undefined,
    'claimAppealResolutionRun',
    { transaction },
  )
  register('appeal-rerun-status')
  await runAndCapture(
    'appeal-rerun-status',
    async () => {
      assert.equal(await getAppealResolutionRunStatus(appealId, runId, options), 'active')
    },
    undefined,
    'getAppealResolutionRunStatus',
    { transaction },
  )
  let savedDraft: Awaited<ReturnType<typeof createModerationAppealDraft>> = null
  register('appeal-rerun-success')
  await runAndCapture(
    'appeal-rerun-success',
    async () => {
      savedDraft = await createModerationAppealDraft(
        {
          appealId,
          runId,
          recommendedAction: 'deny',
          aiPublicResponse: 'EXPLAIN fixture',
          aiInternalResponse: 'EXPLAIN fixture',
          model: 'explain-fixture',
        },
        options,
      )
      assert(savedDraft)
    },
    undefined,
    'createModerationAppealDraft',
    { transaction },
  )
  await captureSuccessfulAppealOutcome(transaction, appealId, runId, savedDraft)

  const failedRunId = await addAppealRun(transaction, appealId)
  register('appeal-rerun-failed')
  await captureRerunMutation(
    transaction,
    'appeal-rerun-failed',
    async () => {
      await markAppealResolutionRunFailed(appealId, failedRunId, options)
      assert.equal(await getAppealResolutionRunStatus(appealId, failedRunId, options), 'failed')
    },
    'markAppealResolutionRunsFailed',
  )
  for (const batchSize of [10, 30] as const) {
    const batchRunIds: string[] = []
    for (let i = 0; i < batchSize; i++) {
      batchRunIds.push(await addAppealRun(transaction, appealId))
    }
    const scenarioId = `appeal-rerun-failed-batch-${batchSize}` as const
    register(scenarioId, batchSize * 2)
    await captureRerunMutation(
      transaction,
      scenarioId,
      async () => {
        assert.equal(
          await markAppealResolutionRunsFailed(
            batchRunIds.map(batchRunId => ({
              appealId,
              runId: batchRunId,
            })),
            options,
          ),
          batchSize,
        )
      },
      'markAppealResolutionRunsFailed',
    )
  }
  const expiredRunId = await addAppealRun(transaction, appealId)
  register('appeal-rerun-expired')
  await captureRerunMutation(
    transaction,
    'appeal-rerun-expired',
    async () => {
      await markAppealResolutionRunExpired(appealId, expiredRunId, options)
      assert.equal(await getAppealResolutionRunStatus(appealId, expiredRunId, options), 'expired')
    },
    'markAppealResolutionRunsExpired',
  )
}

async function captureSuccessfulAppealOutcome(
  transaction: TransactionQuery,
  appealId: string,
  runId: string,
  draft: Awaited<ReturnType<typeof createModerationAppealDraft>>,
): Promise<void> {
  assert(draft?.ai_drafted_at && draft.latest_lifecycle_change_id)
  const { ai_drafted_at: draftedAt, latest_lifecycle_change_id: changeId } = draft
  registerScenarioContract('appeal-rerun-result', {
    expectations: [
      { kind: 'maxProcessedRows', relation: 'moderation_appeal_lifecycle_changes', max: 0 },
      { kind: 'maxProcessedRows', relation: 'moderation_appeal_resolution_runs', max: 3 },
    ],
    forbidSequentialScans: ['moderation_appeal_resolution_runs'],
  })
  await runAndCapture(
    'appeal-rerun-result',
    async () => {
      assert.deepEqual(
        await getAppealResolutionRunOutcome(appealId, runId, { query: transaction }),
        {
          run_id: runId,
          status: 'succeeded',
          ai_drafted_at: draftedAt.toISOString(),
          latest_lifecycle_change_id: changeId,
        },
      )
    },
    undefined,
    'getAppealResolutionRunOutcome',
    { transaction },
  )
}

async function addAppealRun(transaction: TransactionQuery, appealId: string): Promise<string> {
  const { rows } = await transaction<{ id: string }>(
    '/* moderationRerunOutcome:addAppealRun */ INSERT INTO moderation_appeal_resolution_runs (moderation_appeal_id) VALUES ($1::uuid) RETURNING id',
    [appealId],
  )
  return rows[0]!.id
}
