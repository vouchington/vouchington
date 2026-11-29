import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { beginTransaction, write } from '@data-stores/psql'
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
import { aiDraftLifecycleMetadata } from '@services/moderator-actions/ai-draft-save'
import { registerScenarioContract } from '../plan-expectations.mts'
import { registerModerationRerunScenario as register } from './moderation-rerun-contract.mts'
import { runAndCapture } from '../run-support.mts'

export async function runAppealScenarios(appealId: string): Promise<void> {
  register('appeal-rerun-admission')
  await runAndCapture(
    'appeal-rerun-admission',
    async () => {
      await using transaction = await beginTransaction()
      await createAppealResolutionRun(transaction, appealId)
      await transaction.rollback()
    },
    undefined,
    'createAppealResolutionRun',
  )

  const runId = await createAppealResolutionRun(write, appealId)
  register('appeal-rerun-claim')
  await runAndCapture(
    'appeal-rerun-claim',
    async () => {
      assert.equal(await claimAppealResolutionRun(appealId, runId), true)
    },
    undefined,
    'claimAppealResolutionRun',
  )
  register('appeal-rerun-status')
  await runAndCapture(
    'appeal-rerun-status',
    async () => {
      assert.equal(await getAppealResolutionRunStatus(appealId, runId), 'active')
    },
    undefined,
    'getAppealResolutionRunStatus',
  )
  let savedDraft: Awaited<ReturnType<typeof createModerationAppealDraft>> = null
  register('appeal-rerun-success')
  await runAndCapture(
    'appeal-rerun-success',
    async () => {
      savedDraft = await createModerationAppealDraft({
        appealId,
        runId,
        recommendedAction: 'deny',
        aiPublicResponse: 'EXPLAIN fixture',
        aiInternalResponse: 'EXPLAIN fixture',
        model: 'explain-fixture',
      })
      assert(savedDraft)
    },
    undefined,
    'createModerationAppealDraft',
  )
  await captureSuccessfulAppealOutcome(appealId, runId, savedDraft)

  const failedRunId = await addAppealRun(appealId)
  register('appeal-rerun-failed')
  await runAndCapture(
    'appeal-rerun-failed',
    async () => {
      await markAppealResolutionRunFailed(appealId, failedRunId)
      assert.equal(await getAppealResolutionRunStatus(appealId, failedRunId), 'failed')
    },
    undefined,
    'markAppealResolutionRunsFailed',
    {
      afterCapture: () => restoreAppealOutcome(failedRunId, 'failed_at'),
    },
  )
  for (const batchSize of [10, 30] as const) {
    const batchRunIds = await Promise.all(
      Array.from({ length: batchSize }, () => addAppealRun(appealId)),
    )
    const scenarioId = `appeal-rerun-failed-batch-${batchSize}` as const
    register(scenarioId, batchSize * 2)
    await runAndCapture(
      scenarioId,
      async () => {
        assert.equal(
          await markAppealResolutionRunsFailed(
            batchRunIds.map(batchRunId => ({
              appealId,
              runId: batchRunId,
            })),
          ),
          batchSize,
        )
      },
      undefined,
      'markAppealResolutionRunsFailed',
      { afterCapture: () => restoreAppealOutcomes(batchRunIds, 'failed_at') },
    )
  }
  const expiredRunId = await addAppealRun(appealId)
  register('appeal-rerun-expired')
  await runAndCapture(
    'appeal-rerun-expired',
    async () => {
      await markAppealResolutionRunExpired(appealId, expiredRunId)
      assert.equal(await getAppealResolutionRunStatus(appealId, expiredRunId), 'expired')
    },
    undefined,
    'markAppealResolutionRunsExpired',
    {
      afterCapture: () => restoreAppealOutcome(expiredRunId, 'expired_at'),
    },
  )
}

async function captureSuccessfulAppealOutcome(
  appealId: string,
  runId: string,
  draft: Awaited<ReturnType<typeof createModerationAppealDraft>>,
): Promise<void> {
  assert(draft?.ai_drafted_at && draft.latest_lifecycle_change_id)
  const { ai_drafted_at: draftedAt, latest_lifecycle_change_id: changeId } = draft
  const auditMetadata = Array.from({ length: 1_000 }, () =>
    aiDraftLifecycleMetadata({ runId: randomUUID(), recommendedAction: 'deny', model: 'fixture' }),
  )
  await write(
    `/* seedAppealDraftOutcomeHistory */
     INSERT INTO moderation_appeal_lifecycle_changes (moderation_appeal_id, change_type, metadata)
     SELECT $1::uuid, 'ai_draft', metadata FROM unnest($2::jsonb[]) AS audit(metadata)`,
    [appealId, auditMetadata],
  )
  await write('/* analyzeAppealDraftOutcomeHistory */ ANALYZE moderation_appeal_lifecycle_changes')
  registerScenarioContract('appeal-rerun-result', {
    expectations: [
      { kind: 'usesIndexes', indexes: ['idx_moderation_appeal_lifecycle_changes__draft_run'] },
      { kind: 'maxProcessedRows', relation: 'moderation_appeal_lifecycle_changes', max: 1 },
      { kind: 'maxProcessedRows', relation: 'moderation_appeal_resolution_runs', max: 3 },
    ],
    forbidSequentialScans: ['moderation_appeal_resolution_runs'],
  })
  await runAndCapture(
    'appeal-rerun-result',
    async () => {
      assert.deepEqual(await getAppealResolutionRunOutcome(appealId, runId), {
        run_id: runId,
        status: 'succeeded',
        ai_drafted_at: draftedAt.toISOString(),
        latest_lifecycle_change_id: changeId,
      })
    },
    undefined,
    'getAppealResolutionRunOutcome',
  )
}

async function addAppealRun(appealId: string): Promise<string> {
  const { rows } = await write<{ id: string }>(
    '/* moderationRerunOutcome:addAppealRun */ INSERT INTO moderation_appeal_resolution_runs (moderation_appeal_id) VALUES ($1::uuid) RETURNING id',
    [appealId],
  )
  return rows[0]!.id
}

async function restoreAppealOutcome(runId: string, column: 'failed_at' | 'expired_at') {
  if (column === 'failed_at')
    await write(
      '/* restoreModerationRerunOutcome:appealFailed */ UPDATE moderation_appeal_resolution_runs SET failed_at = NULL WHERE id = $1::uuid',
      [runId],
    )
  else
    await write(
      '/* restoreModerationRerunOutcome:appealExpired */ UPDATE moderation_appeal_resolution_runs SET expired_at = NULL WHERE id = $1::uuid',
      [runId],
    )
}

async function restoreAppealOutcomes(runIds: readonly string[], column: 'failed_at') {
  await write(
    `/* restoreModerationRerunOutcome:appealFailedBatch */ UPDATE moderation_appeal_resolution_runs SET ${column} = NULL WHERE id = ANY($1::uuid[])`,
    [runIds],
  )
}
