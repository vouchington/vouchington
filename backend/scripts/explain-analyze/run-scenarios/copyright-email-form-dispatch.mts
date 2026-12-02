import assert from 'node:assert/strict'
import { randomInt } from 'node:crypto'
import { beginTransaction, write, type QueryExecutor } from '@data-stores/psql'
import { encodeCursor } from '@modules/pagination'
import { getPendingCopyrightAgentDispatches } from '@services/copyright-notices/reconcile-agent-dispatches'
import {
  getCopyrightAgentDispatchLimits,
  getCopyrightNoticesWorkLimit,
} from '@services/copyright-notices/work-limits'
import { registerScenarioContract, type PlanExpectation } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import { seedCopyrightEmailDispatch } from '../seed-data/copyright-email-dispatch.mts'
import { seedCopyrightFormDispatch } from '../seed-data/copyright-form-dispatch.mts'
import { runCopyrightEmailDispatchPages } from './copyright-email-dispatch-pages.mts'
import {
  runCopyrightDenseFormEffectPage,
  runCopyrightFormEffectPages,
} from './copyright-form-effect-dispatch.mts'

const pageSize = 100
const operation = 'getPendingCopyrightAgentDispatches'

function screeningPlanCaps(first: boolean): PlanExpectation[] {
  const inspected = first ? 1_000 : 101
  return [
    { kind: 'queryBinds', token: 'LIMIT LEAST' },
    {
      kind: 'usesIndexes',
      indexes: ['uq_copyright_notice_form_intakes__submission_id'],
      noSort: true,
    },
    { kind: 'maxProcessedRows', relation: 'copyright_notice_form_intakes', max: inspected },
    {
      kind: 'maxProcessedRows',
      relation: 'copyright_notice_form_screening_attempts',
      max: inspected,
    },
    { kind: 'maxProcessedRows', relation: 'copyright_notices', max: first ? 0 : inspected },
    {
      kind: 'maxProcessedRows',
      relation: 'copyright_notice_form_screening_work_items',
      max: first ? inspected : 0,
    },
    ...(first
      ? [
          {
            kind: 'usesIndexes',
            indexes: ['copyright_notice_form_screening_work_items_pkey'],
          } as const,
        ]
      : []),
  ]
}

export async function runCopyrightEmailFormDispatchCapacityScenarios() {
  // These IDs precede the shared EXPLAIN fixtures without adding a test-only IDs predicate.
  const timestamp = Date.UTC(1970, 0, 2) + randomInt(86_400_000)
  try {
    await using transaction = await beginTransaction()
    const email = await seedCopyrightEmailDispatch(transaction, timestamp, 2 * pageSize + 1)
    const form = await seedCopyrightFormDispatch(transaction, timestamp, 2 * pageSize + 1)
    await analyzeCopyrightEmailFormDispatch(transaction)
    await runCopyrightEmailDispatchPages(transaction, email, pageSize)
    const seededRows = { ...email.seededRows, ...form.seededRows }
    const screeningCap = getCopyrightNoticesWorkLimit('agent_form_screening_inspected_row_cap')
    assert.equal(screeningCap, 1_000)
    const lastLiveScreeningId = form.intakeSubmissionIds[screeningCap - 1]!
    const kind = 'form-screening'
    const { batchSize } = getCopyrightAgentDispatchLimits(kind)
    assert.equal(batchSize, pageSize)
    const cursor: { after?: string } = {}
    const pending = form.pendingByStage[kind]
    const pages = [
      { suffix: 'first', expected: [] },
      { suffix: 'after-live-leases', expected: pending.slice(0, pageSize) },
      { suffix: 'continuation', expected: pending.slice(pageSize, 2 * pageSize) },
    ]
    for (const { suffix, expected } of pages) {
      const scenario = `copyright-agent-dispatch-${kind}-${suffix}`
      registerScenarioContract(scenario, {
        seededRows,
        expectations: [
          { kind: 'queryBinds', token: 'LIMIT' },
          ...screeningPlanCaps(suffix === 'first'),
        ],
      })
      await runAndCapture(
        scenario,
        async () => {
          const page = await getPendingCopyrightAgentDispatches({
            kind,
            query: transaction,
            limit: batchSize,
            after: cursor.after,
          })
          assert.deepEqual(
            page.results,
            expected.map(submissionId => ({ kind, submissionId })),
          )
          assert.deepEqual(page.page_info, {
            has_next_page: true,
            start_cursor: expected.length > 0 ? encodeCursor({ id: expected[0]! }) : null,
            end_cursor: encodeCursor({ id: expected.at(-1) ?? lastLiveScreeningId }),
          })
          cursor.after = page.page_info.end_cursor!
        },
        `${kind}-${suffix}`,
        operation,
        // Screening work leases are seeded relative to the database's wall clock.
        { exactCapturedNames: [operation], useWallClock: true, transaction },
      )
    }
    await runCopyrightFormEffectPages(transaction, form, seededRows)
    const dense = await seedCopyrightFormDispatch(transaction, timestamp + 2, 1_201, {
      effectsOnly: true,
    })
    await analyzeCopyrightEmailFormDispatch(transaction)
    await runCopyrightDenseFormEffectPage(transaction, dense, form.intakeSubmissionIds.at(-1)!)
  } finally {
    await analyzeCopyrightEmailFormDispatch(write)
  }
}

async function analyzeCopyrightEmailFormDispatch(query: QueryExecutor) {
  await query(`/* analyzeCopyrightEmailFormDispatch */
    ANALYZE copyright_notice_email_intake_receipts, copyright_notice_email_intakes,
      copyright_notice_email_intake_parses, copyright_notices, copyright_notice_submissions,
      copyright_notice_form_intakes, copyright_notice_form_screening_attempts,
      copyright_notice_form_screening_work_items, copyright_notice_form_screenings,
      copyright_notice_targets, copyright_notice_target_images,
      copyright_notice_delivery_work_items, copyright_notice_delivery_recipients`)
}
