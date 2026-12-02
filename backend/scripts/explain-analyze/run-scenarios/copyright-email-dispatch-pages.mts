import type { TransactionQuery } from '@data-stores/psql'
import assert from 'node:assert/strict'
import { encodeCursor } from '@modules/pagination'
import { getPendingCopyrightAgentDispatches } from '@services/copyright-notices/reconcile-agent-dispatches'
import { getCopyrightAgentDispatchLimits } from '@services/copyright-notices/work-limits'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import type { seedCopyrightEmailDispatch } from '../seed-data/copyright-email-dispatch.mts'

const operation = 'getPendingCopyrightAgentDispatches'

export async function runCopyrightEmailDispatchPages(
  transaction: TransactionQuery,
  email: Awaited<ReturnType<typeof seedCopyrightEmailDispatch>>,
  pageSize: number,
) {
  const { batchSize } = getCopyrightAgentDispatchLimits('email')
  assert.equal(batchSize, pageSize)
  const firstPending = email.pendingIds.slice(0, pageSize)
  const nextPending = email.pendingIds.slice(pageSize, 2 * pageSize)
  const pages = [
    { suffix: 'first', expected: [], endId: email.firstWindowEndId, eligibilityReads: 0 },
    {
      suffix: 'continuation',
      expected: firstPending,
      endId: firstPending.at(-1)!,
      eligibilityReads: 201,
    },
    {
      suffix: 'pending-continuation',
      expected: nextPending,
      endId: nextPending.at(-1)!,
      eligibilityReads: 101,
    },
  ]
  const cursor: { after?: string } = {}
  for (const { suffix, expected, endId, eligibilityReads } of pages) {
    const scenario = `copyright-agent-dispatch-email-${suffix}`
    registerScenarioContract(scenario, {
      seededRows: email.seededRows,
      expectations: [
        { kind: 'queryBinds', token: 'LEAST' },
        {
          kind: 'usesIndexes',
          indexes: ['uq_copyright_notice_email_intake_parses__intake_id'],
          noSort: true,
        },
        { kind: 'maxBitmapIndexRows', max: 0 },
        {
          kind: 'maxProcessedRows',
          relation: 'copyright_notice_email_intakes',
          max: eligibilityReads,
        },
        {
          kind: 'maxProcessedRows',
          relation: 'copyright_notice_email_intake_receipts',
          max: eligibilityReads,
        },
        { kind: 'maxProcessedRows', relation: 'copyright_notice_email_intake_parses', max: 1_000 },
      ],
    })
    await runAndCapture(
      scenario,
      async () => {
        const page = await getPendingCopyrightAgentDispatches({
          kind: 'email',
          query: transaction,
          limit: batchSize,
          after: cursor.after,
        })
        assert.deepEqual(
          page.results,
          expected.map(intakeId => ({ kind: 'email', intakeId })),
        )
        assert.deepEqual(page.page_info, {
          has_next_page: true,
          start_cursor: expected.length > 0 ? encodeCursor({ id: expected[0]! }) : null,
          end_cursor: encodeCursor({ id: endId }),
        })
        cursor.after = page.page_info.end_cursor!
      },
      `email-${suffix}`,
      operation,
      { exactCapturedNames: [operation], transaction },
    )
  }
}
