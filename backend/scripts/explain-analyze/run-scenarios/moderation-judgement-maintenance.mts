import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { beginTransaction, write, type TransactionQuery } from '@data-stores/psql'
import { getUndispatchedJudgements } from '@services/moderation-reports/dispatch-state'
import { moderationReportsWorkConfig } from '@services/moderation-reports/work-limits'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import {
  DECISION_INSTANT,
  DISPATCH,
  seedJudgementMaintenanceFixture,
} from '../seed-data/moderation-judgement-maintenance.mts'

export async function runModerationJudgementMaintenanceScenarios(): Promise<void> {
  const fixtureTag = `explain-judgements-${randomUUID()}`
  const restore = overrideDynamicConfigFieldsForTest(moderationReportsWorkConfig, {
    dispatch_batch_size: DISPATCH,
    dispatch_min_age_seconds: 120,
    dispatch_max_age_seconds: 1800,
  })
  try {
    await using transaction = await beginTransaction()
    const { dispatchTargets, dispatchIds } = await seedJudgementMaintenanceFixture(
      transaction,
      fixtureTag,
    )
    await transaction(
      '/* analyzeJudgementMaintenance */ ANALYZE moderation_reports, moderation_report_judgements, users',
    )
    await captureDispatch(transaction, dispatchTargets, dispatchIds)
  } finally {
    restore()
    await write(
      '/* restoreJudgementMaintenanceStats */ ANALYZE moderation_reports, moderation_report_judgements, users',
    )
  }
}

async function captureDispatch(
  transaction: TransactionQuery,
  dispatchTargets: string[],
  dispatchIds: string[],
) {
  const scenario = 'moderation-undispatched-judgements-at-cap'
  const query = 'getUndispatchedJudgements'
  registerScenarioContract(scenario, {
    expectations: [
      // A bitmap path can inspect and sort the full 201-row eligible window.
      { kind: 'maxProcessedRows', relation: 'moderation_report_judgements', max: DISPATCH + 1 },
      { kind: 'maxInputRows', nodeType: 'Sort', max: DISPATCH + 1 },
    ],
  })
  await runAndCapture(
    scenario,
    async () => {
      assert.deepEqual(
        await getUndispatchedJudgements({ query: transaction }),
        dispatchIds.slice(0, DISPATCH).map((judgement_id, index) => ({
          judgement_id,
          entity_type: 'user',
          entity_id: dispatchTargets[index],
          community_id: null,
        })),
      )
    },
    undefined,
    query,
    { decisionInstant: DECISION_INSTANT, exactCapturedNames: [query], transaction },
  )
}
