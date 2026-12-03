import assert from 'node:assert/strict'
import { beginTransaction, write } from '@data-stores/psql'
import { encodeCursor } from '@modules/pagination'
import { searchSuspendedClaimantAutomaticRestrictionNoticeIds } from '@services/copyright-notices/claimant-suspension-lifts'
import { getCopyrightSweepLimits } from '@services/copyright-notices/work-limits'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import {
  analyzeCopyrightSuspendedClaimantRecovery,
  seedCopyrightSuspendedClaimantRecovery,
} from '../seed-data/copyright-suspended-claimant-recovery.mts'

const operation = 'searchSuspendedClaimantAutomaticRestrictionNoticeIds'

export async function runCopyrightSuspendedClaimantRecoveryCapacityScenarios(): Promise<void> {
  const { batchSize } = getCopyrightSweepLimits('suspended')
  assert.equal(batchSize, 100)
  try {
    await using transaction = await beginTransaction()
    const fixture = await seedCopyrightSuspendedClaimantRecovery(transaction)
    assert.equal(fixture.eligibleIds.length, 250)
    let after: string | undefined
    for (const [index, suffix] of ['first', 'continuation'].entries()) {
      const scenario = `copyright-suspended-claimant-recovery-${suffix}`
      const ids = fixture.eligibleIds.slice(index * batchSize, (index + 1) * batchSize)
      registerScenarioContract(scenario, {
        seededRows: fixture.seededRows,
        expectations: [
          { kind: 'queryBinds', token: 'LIMIT' },
          { kind: 'usesIndexes', indexes: ['copyright_notices_pkey'], noSort: true },
          { kind: 'maxProcessedRows', relation: 'copyright_notice_targets', max: 1501 },
          { kind: 'maxProcessedRows', relation: 'copyright_restrictions', max: 1250 },
        ],
      })
      const cursor: { after?: string; next?: string } = { after }
      await runAndCapture(
        scenario,
        async () => {
          const page = await searchSuspendedClaimantAutomaticRestrictionNoticeIds({
            query: transaction,
            limit: batchSize,
            after: cursor.after,
          })
          assert.deepEqual(page, {
            results: ids,
            page_info: {
              has_next_page: true,
              start_cursor: encodeCursor({ id: ids[0]! }),
              end_cursor: encodeCursor({ id: ids.at(-1)! }),
            },
          })
          cursor.next = page.page_info.end_cursor!
        },
        suffix,
        operation,
        { transaction, exactCapturedNames: [operation] },
      )
      assert.ok(cursor.next)
      after = cursor.next
    }
  } finally {
    await analyzeCopyrightSuspendedClaimantRecovery(write)
    await write(`/* vacuumCopyrightSuspendedClaimantRecovery */ VACUUM (ANALYZE) user_suspensions`)
  }
}
