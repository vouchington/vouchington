import type { TransactionQuery } from '@data-stores/psql'
import assert from 'node:assert/strict'
import { encodeCursor } from '@modules/pagination'
import { getPendingCopyrightAgentDispatches } from '@services/copyright-notices/reconcile-agent-dispatches'
import {
  getCopyrightAgentDispatchLimits,
  getCopyrightNoticesWorkLimit,
} from '@services/copyright-notices/work-limits'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import type { seedCopyrightFormDispatch } from '../seed-data/copyright-form-dispatch.mts'

const pageSize = 100

export async function runCopyrightFormEffectPages(
  transaction: TransactionQuery,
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
    {
      suffix: 'first',
      expected: [],
      endId: form.intakeSubmissionIds[cap - 1]!,
      intakeRows: cap,
      deliveryRows: cap,
    },
    {
      suffix: 'continuation',
      expected: [],
      endId: form.intakeSubmissionIds[2 * cap - 1]!,
      intakeRows: cap,
      deliveryRows: cap,
    },
    {
      suffix: 'matching',
      expected: pending.slice(0, pageSize),
      endId: pending[pageSize - 1]!,
      intakeRows: 302,
      deliveryRows: 302,
    },
    {
      suffix: 'matching-continuation',
      expected: pending.slice(pageSize, 2 * pageSize),
      endId: pending[2 * pageSize - 1]!,
      intakeRows: 101,
      deliveryRows: 101,
    },
  ]
  for (const [index, page] of pages.entries()) {
    const after = index === 0 ? undefined : encodeCursor({ id: pages[index - 1]!.endId })
    await captureFormEffectPage(transaction, { ...page, after }, seededRows)
  }
}

export async function runCopyrightDenseFormEffectPage(
  transaction: TransactionQuery,
  dense: Awaited<ReturnType<typeof seedCopyrightFormDispatch>>,
  afterId: string,
) {
  const expected = dense.pendingByStage['form-effect'].slice(0, pageSize)
  await captureFormEffectPage(
    transaction,
    {
      suffix: 'dense',
      after: encodeCursor({ id: afterId }),
      expected,
      endId: expected.at(-1)!,
      intakeRows: 101,
      deliveryRows: 101,
    },
    dense.seededRows,
  )
}

async function captureFormEffectPage(
  transaction: TransactionQuery,
  spec: {
    suffix: string
    after: string | undefined
    expected: readonly string[]
    endId: string
    intakeRows: number
    deliveryRows: number
  },
  seededRows: Readonly<Record<string, number>>,
) {
  const { suffix, after, expected, endId, intakeRows, deliveryRows } = spec
  const scenario = `copyright-agent-dispatch-form-effect-${suffix}`
  const operationName = 'getPendingCopyrightFormEffectDispatches'
  registerScenarioContract(scenario, {
    seededRows,
    expectations: [
      { kind: 'queryBinds', token: 'LIMIT LEAST' },
      {
        kind: 'usesIndexes',
        indexes: ['uq_copyright_notice_form_intakes__submission_id'],
        noSort: true,
      },
      { kind: 'maxProcessedRows', relation: 'copyright_notice_form_intakes', max: intakeRows },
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
      const kind = 'form-effect'
      const page = await getPendingCopyrightAgentDispatches({
        kind,
        limit: pageSize,
        after,
        query: transaction,
      })
      assert.deepEqual(
        page.results,
        expected.map(submissionId => ({ kind, submissionId })),
      )
      assert.deepEqual(page.page_info, {
        has_next_page: true,
        start_cursor: expected.length === 0 ? null : encodeCursor({ id: expected[0]! }),
        end_cursor: encodeCursor({ id: endId }),
      })
    },
    suffix,
    operationName,
    { exactCapturedNames: [operationName], useWallClock: true, transaction },
  )
}
