import assert from 'node:assert/strict'
import { beginTransaction, write } from '@data-stores/psql'
import { selectBlockedCopyrightRestoreIntentIds } from '@services/copyright-notices/court-hold-restore-replay'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import { seedCopyrightRestoreIntents } from '../seed-data/copyright-restore-intents.mts'

const pageSize = 100
const scenario = 'copyright-blocked-restore-intents-at-cap'
const operation = 'selectBlockedCopyrightRestoreIntentIds'

export async function runCopyrightRestoreIntentCapacityScenario(): Promise<void> {
  try {
    await using transaction = await beginTransaction()
    const fixture = await seedCopyrightRestoreIntents(transaction)
    registerScenarioContract(scenario, {
      seededRows: {
        copyright_notice_action_work_items: fixture.intentCount,
        copyright_notice_targets: fixture.targetCount,
        copyright_restrictions: fixture.targetCount,
      },
      expectations: [
        { kind: 'queryBinds', token: 'LIMIT' },
        {
          kind: 'usesIndexes',
          indexes: ['copyright_notice_action_work_items_copyright_notice_id_id_key'],
        },
        { kind: 'maxProcessedRows', relation: 'copyright_notice_action_work_items', max: 200 },
        { kind: 'maxInputRows', nodeType: 'Sort', max: 120 },
      ],
    })
    await runAndCapture(
      scenario,
      async () => {
        assert.equal(fixture.eligibleIds.length, 120)
        assert.deepEqual(
          await selectBlockedCopyrightRestoreIntentIds(fixture.noticeId, transaction),
          fixture.eligibleIds.slice(0, pageSize),
        )
      },
      undefined,
      operation,
      { exactCapturedNames: [operation], transaction },
    )
  } finally {
    await write(
      '/* restoreCopyrightRestoreIntentStats */ ANALYZE copyright_notice_targets, copyright_restrictions, copyright_notice_action_work_items',
    )
  }
}
