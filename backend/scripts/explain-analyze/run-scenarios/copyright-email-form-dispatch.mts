import assert from 'node:assert/strict'
import { randomInt } from 'node:crypto'
import { write } from '@data-stores/psql'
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

const pageSize = 100
const operation = 'getPendingCopyrightAgentDispatches'
const stageNames = ['email', 'form-screening'] as const
const stagePlanCaps = {
  email: [
    // Both plans scan retained intake and parse history. Tighten after #6619.
    { kind: 'maxProcessedRows', relation: 'copyright_notice_email_intakes', max: 9_824 },
    { kind: 'maxProcessedRows', relation: 'copyright_notice_email_intake_parses', max: 2_254 },
    { kind: 'maxInputRows', nodeType: 'Sort', max: 232 },
  ],
} satisfies Record<Exclude<(typeof stageNames)[number], 'form-screening'>, PlanExpectation[]>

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
  const email = await seedCopyrightEmailDispatch(timestamp, 2 * pageSize + 1)
  try {
    const form = await seedCopyrightFormDispatch(timestamp, 2 * pageSize + 1)
    try {
      await write(`/* analyzeCopyrightEmailFormDispatch */
        ANALYZE copyright_notice_email_intake_receipts, copyright_notice_email_intakes,
          copyright_notice_email_intake_parses, copyright_notices, copyright_notice_submissions,
          copyright_notice_form_intakes, copyright_notice_form_screening_attempts,
          copyright_notice_form_screening_work_items, copyright_notice_form_screenings,
          copyright_notice_targets, copyright_notice_target_images,
          copyright_notice_delivery_work_items, copyright_notice_delivery_recipients`)
      const pending = { email: email.pendingIds, ...form.pendingByStage }
      const seededRows = { ...email.seededRows, ...form.seededRows }
      assert.equal(getCopyrightNoticesWorkLimit('agent_form_screening_inspected_row_cap'), 1_000)
      for (const kind of stageNames) {
        const { batchSize } = getCopyrightAgentDispatchLimits(kind)
        assert.equal(batchSize, pageSize)
        const cursor: { after?: string } = {}
        const pages = [
          ...(kind === 'form-screening' ? [{ suffix: 'first', expected: [] }] : []),
          {
            suffix: kind === 'form-screening' ? 'after-live-leases' : 'first',
            expected: pending[kind].slice(0, pageSize),
          },
          { suffix: 'continuation', expected: pending[kind].slice(pageSize, 2 * pageSize) },
        ]
        for (const { suffix, expected } of pages) {
          const scenario = `copyright-agent-dispatch-${kind}-${suffix}`
          registerScenarioContract(scenario, {
            seededRows,
            expectations: [
              { kind: 'queryBinds', token: 'LIMIT' },
              ...(kind === 'form-screening'
                ? screeningPlanCaps(suffix === 'first')
                : stagePlanCaps[kind]),
            ],
          })
          await runAndCapture(
            scenario,
            async () => {
              const page = await getPendingCopyrightAgentDispatches({
                kind,
                limit: batchSize,
                after: cursor.after,
              })
              assert.deepEqual(
                page.results,
                expected.map(id =>
                  kind === 'email' ? { kind, intakeId: id } : { kind, submissionId: id },
                ),
              )
              assert.deepEqual(page.page_info, {
                has_next_page: true,
                start_cursor: expected.length > 0 ? encodeCursor({ id: expected[0]! }) : null,
                end_cursor: encodeCursor({ id: expected.at(-1) ?? form.lastLiveScreeningId }),
              })
              cursor.after = page.page_info.end_cursor!
            },
            `${kind}-${suffix}`,
            operation,
            // Screening work leases are seeded relative to the database's wall clock.
            { exactCapturedNames: [operation], useWallClock: true },
          )
        }
      }
      await runFormEffectPages(form, seededRows)
    } finally {
      await form.cleanup()
    }
  } finally {
    await email.cleanup()
  }
}

async function runFormEffectPages(
  form: Awaited<ReturnType<typeof seedCopyrightFormDispatch>>,
  seededRows: Readonly<Record<string, number>>,
) {
  const kind = 'form-effect'
  const { batchSize } = getCopyrightAgentDispatchLimits(kind)
  assert.equal(batchSize, pageSize)
  const cap = getCopyrightNoticesWorkLimit('agent_form_effect_inspected_row_cap')
  assert.equal(cap, 1_000)
  const pending = form.pendingByStage[kind]
  const pages = [
    { suffix: 'first', expected: [], endId: form.intakeSubmissionIds[cap - 1]!, deliveryRows: 0 },
    {
      suffix: 'continuation',
      expected: [],
      endId: form.intakeSubmissionIds[2 * cap - 1]!,
      deliveryRows: 0,
    },
    {
      suffix: 'matching',
      expected: pending.slice(0, pageSize),
      endId: pending[pageSize - 1]!,
      deliveryRows: 201,
    },
    {
      suffix: 'matching-continuation',
      expected: pending.slice(pageSize, 2 * pageSize),
      endId: pending[2 * pageSize - 1]!,
      deliveryRows: 101,
    },
  ]
  const formEffectOperation = 'getPendingCopyrightFormEffectDispatches'
  for (const [index, { suffix, expected, endId, deliveryRows }] of pages.entries()) {
    const after = index === 0 ? undefined : encodeCursor({ id: pages[index - 1]!.endId })
    const scenario = `copyright-agent-dispatch-form-effect-${suffix}`
    registerScenarioContract(scenario, {
      seededRows,
      expectations: [
        { kind: 'queryBinds', token: 'LEAST' },
        {
          kind: 'usesIndexes',
          indexes: ['uq_copyright_notice_form_intakes__submission_id'],
          noSort: true,
        },
        { kind: 'maxProcessedRows', relation: 'copyright_notice_form_intakes', max: cap },
        {
          kind: 'maxProcessedRows',
          relation: 'copyright_notice_delivery_work_items',
          max: deliveryRows,
        },
      ],
    })
    await runAndCapture(
      scenario,
      async () => {
        const page = await getPendingCopyrightAgentDispatches({ kind, limit: batchSize, after })
        assert.deepEqual(
          page.results,
          expected.map(submissionId => ({ kind, submissionId })),
        )
        const endCursor = encodeCursor({ id: endId })
        assert.deepEqual(page.page_info, {
          has_next_page: true,
          start_cursor: expected.length === 0 ? null : encodeCursor({ id: expected[0]! }),
          end_cursor: endCursor,
        })
      },
      suffix,
      formEffectOperation,
      { exactCapturedNames: [formEffectOperation], useWallClock: true },
    )
  }
}
