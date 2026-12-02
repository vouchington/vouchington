import assert from 'node:assert/strict'
import { beginTransaction, write, type TransactionQuery } from '@data-stores/psql'
import { encodeCursor } from '@modules/pagination'
import { recoverMissingDecisionAssessments } from '@services/copyright-notices/enforcement-recovery'
import { getCopyrightSweepLimits } from '@services/copyright-notices/work-limits'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runCopyrightLateHoldCapacity } from './copyright-late-hold-capacity.mts'
import { runAndCapture } from '../run-support.mts'
import {
  RECOVERY_ANALYZE_SQL,
  seedCopyrightDecisionRecovery,
} from '../seed-data/copyright-decision-recovery.mts'

const PAGE_SIZE = 100
const RECOVERY_FIRST_SCENARIO = 'copyright-decision-assessment-recovery-first'
const RECOVERY_CONTINUATION_SCENARIO = 'copyright-decision-assessment-recovery-continuation'
const RECOVERY_EMAIL_TAIL_SCENARIO = 'copyright-decision-assessment-recovery-email-tail'
const RECOVERY_OP = 'recoverMissingCopyrightDecisionAssessments'

async function captureRecoveryPage(
  transaction: TransactionQuery,
  options: {
    scenario: string
    tag: string
    seededRows: Record<string, number>
    expectedIds: string[]
    after?: string
    maxSubmissions: number
  },
): Promise<string> {
  const emailTail = options.scenario === RECOVERY_EMAIL_TAIL_SCENARIO
  const emailRows = emailTail ? 101 : 51
  // Summing EXPLAIN's per-loop averages can yield fractional work estimates.
  registerScenarioContract(options.scenario, {
    seededRows: options.seededRows,
    expectations: [
      { kind: 'queryBinds', token: 'LIMIT' },
      ...(options.scenario === RECOVERY_CONTINUATION_SCENARIO
        ? [
            {
              kind: 'usesIndexes' as const,
              indexes: ['idx_copyright_notice_submissions__unassessed'],
            },
          ]
        : []),
      {
        kind: 'maxProcessedRows',
        relation: 'copyright_notice_submissions',
        max: options.maxSubmissions,
      },
      {
        kind: 'maxProcessedRows',
        relation: 'copyright_notice_form_intakes',
        max: emailTail ? 0 : 51.5,
      },
      {
        kind: 'maxProcessedRows',
        relation: 'copyright_notice_form_intake_reviews',
        max: emailTail ? 1 : 52,
      },
      {
        kind: 'maxProcessedRows',
        relation: 'copyright_notice_email_intake_notice_links',
        max: emailRows,
      },
      {
        kind: 'maxProcessedRows',
        relation: 'copyright_notice_email_intake_receipts',
        max: emailRows,
      },
      { kind: 'maxInputRows', nodeType: 'Sort', max: 0 },
      { kind: 'noSeqScan', relation: 'copyright_notice_form_intakes' },
      { kind: 'noSeqScan', relation: 'copyright_notice_form_intake_reviews' },
      { kind: 'noSeqScan', relation: 'copyright_notice_email_intake_notice_links' },
      { kind: 'noSeqScan', relation: 'copyright_notice_email_intake_receipts' },
    ],
  })
  let endCursor: string | null = null
  await runAndCapture(
    options.scenario,
    async () => {
      const page = await recoverMissingDecisionAssessments(
        {
          limit: PAGE_SIZE,
          ...(options.after !== undefined ? { after: options.after } : {}),
        },
        transaction,
      )
      assert.deepEqual(page, {
        results: options.expectedIds,
        page_info: {
          has_next_page: true,
          start_cursor: encodeCursor({ id: options.expectedIds[0]! }),
          end_cursor: encodeCursor({ id: options.expectedIds.at(-1)! }),
        },
      })
      endCursor = page.page_info.end_cursor
    },
    options.tag,
    RECOVERY_OP,
    { transaction },
  )
  assert.ok(endCursor)
  return endCursor
}

export async function runCopyrightDecisionRecoveryAndHoldsScenarios(): Promise<void> {
  const { batchSize } = getCopyrightSweepLimits()
  assert.equal(batchSize, PAGE_SIZE)

  await runCopyrightLateHoldCapacity()

  try {
    await using transaction = await beginTransaction()
    const recovery = await seedCopyrightDecisionRecovery(transaction)
    const firstEndCursor = await captureRecoveryPage(transaction, {
      scenario: RECOVERY_FIRST_SCENARIO,
      tag: 'first',
      seededRows: recovery.seededRows,
      expectedIds: recovery.unassessedSubmissionIds.slice(0, PAGE_SIZE),
      maxSubmissions: 205,
    })
    await captureRecoveryPage(transaction, {
      scenario: RECOVERY_CONTINUATION_SCENARIO,
      tag: 'continuation',
      seededRows: recovery.seededRows,
      expectedIds: recovery.unassessedSubmissionIds.slice(PAGE_SIZE, PAGE_SIZE * 2),
      after: firstEndCursor,
      maxSubmissions: 205,
    })
    // The sweep assesses 100 of the 500 email-only rows before EXPLAIN replays the candidate query.
    // The replay probes the remaining email-only rows on its way to the next eligible form row.
    await captureRecoveryPage(transaction, {
      scenario: RECOVERY_EMAIL_TAIL_SCENARIO,
      tag: 'email-tail',
      seededRows: recovery.seededRows,
      expectedIds: recovery.emailOnlyTailIds.slice(0, PAGE_SIZE),
      after: encodeCursor({ id: recovery.emailOnlyTailCursor }),
      maxSubmissions: 502,
    })
  } finally {
    await write(RECOVERY_ANALYZE_SQL)
  }
}
