import { beginTransaction, write } from '@data-stores/psql'
import assert from 'node:assert/strict'
import { searchDueCopyrightCachePurgeIds } from '@services/copyright-notices/action-delivery-state'
import { getCopyrightSweepLimits } from '@services/copyright-notices/work-limits'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import {
  analyzeCopyrightActionIntentRecovery,
  seedCopyrightActionIntentRecovery,
} from '../seed-data/copyright-action-intent-recovery.mts'

const operation = 'searchDueCopyrightCachePurgeIds'
const scenario = 'copyright-cache-purge-recovery-due'
const pageSize = 100
// A backlog large enough that reading it whole costs more than walking the index to the page.
const duePurges = 2000

export async function runCopyrightCachePurgeRecoveryScenarios(): Promise<void> {
  const { batchSize } = getCopyrightSweepLimits('purges')
  assert.equal(batchSize, pageSize)
  try {
    await using transaction = await beginTransaction()
    const fixture = await seedCopyrightActionIntentRecovery(transaction)
    // Some purges are due, as many are backed off past the evaluation time, and the rest confirmed.
    await transaction(
      `/* seedCopyrightCachePurgeRecovery:work */ INSERT INTO copyright_notice_cache_purge_work_items
        (copyright_notice_action_work_item_id, is_legal_removal, available_at, completed_at)
        SELECT id, TRUE,
          CASE WHEN ordinality <= $2::integer THEN $3::timestamptz - interval '1 minute'
            ELSE $3::timestamptz + interval '1 hour' END,
          CASE WHEN ordinality > 2 * $2::integer THEN $3::timestamptz END
        FROM copyright_notice_action_work_items
        JOIN unnest($1::uuid[]) WITH ORDINALITY AS seeded(id, ordinality) USING (id)`,
      [fixture.eligibleIds.concat(fixture.otherIds), duePurges, fixture.evaluatedAt],
    )
    await transaction(
      '/* analyzeCopyrightCachePurgeRecovery */ ANALYZE copyright_notice_cache_purge_work_items',
    )
    registerScenarioContract(scenario, {
      seededRows: { copyright_notice_cache_purge_work_items: fixture.intentCount },
      expectations: [
        { kind: 'queryBinds', token: 'LIMIT' },
        {
          kind: 'maxProcessedRows',
          relation: 'copyright_notice_cache_purge_work_items',
          max: pageSize + 1,
        },
        { kind: 'maxInputRows', nodeType: 'Sort', max: 0 },
      ],
    })
    await runAndCapture(
      scenario,
      async () => {
        const page = await searchDueCopyrightCachePurgeIds({
          now: fixture.evaluatedAt,
          limit: batchSize,
          query: transaction,
        })
        assert.equal(page.results.length, pageSize)
        assert.equal(page.page_info.has_next_page, true)
      },
      'due',
      operation,
      { exactCapturedNames: [operation], transaction },
    )
  } finally {
    await analyzeCopyrightActionIntentRecovery(write)
  }
}
