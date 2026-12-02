import { beginTransaction, write, type TransactionQuery } from '@data-stores/psql'
import assert from 'node:assert/strict'
import { encodeCursor } from '@modules/pagination'
import { getPendingCopyrightAgentDispatches } from '@services/copyright-notices/reconcile-agent-dispatches'
import { getCopyrightNoticesWorkLimit } from '@services/copyright-notices/work-limits'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import {
  analyzeCopyrightAgentDispatch,
  copyrightAgentDispatchStages,
  seedCopyrightAgentDispatch,
} from '../seed-data/copyright-agent-dispatch.mts'

const pageSize = 100
const operation = 'getPendingCopyrightSubmissionDispatches'
type Stage = (typeof copyrightAgentDispatchStages)[number]

export async function runCopyrightAgentDispatchCapacityScenarios() {
  try {
    await using transaction = await beginTransaction()
    const fixture = await seedCopyrightAgentDispatch(transaction, 2 * pageSize + 1)
    await analyzeCopyrightAgentDispatch(transaction)
    for (const kind of copyrightAgentDispatchStages) {
      await captureStage(transaction, kind, fixture)
    }
  } finally {
    await analyzeCopyrightAgentDispatch(write)
  }
}

async function captureStage(
  transaction: TransactionQuery,
  kind: Stage,
  fixture: Awaited<ReturnType<typeof seedCopyrightAgentDispatch>>,
) {
  const cap = getCopyrightNoticesWorkLimit(
    kind === 'appeal'
      ? 'agent_appeal_inspected_row_cap'
      : 'agent_submission_guidance_inspected_row_cap',
  )
  assert.equal(cap, 1_000)
  const inspected = fixture.submittedByStage[kind]
  const pending = fixture.pendingByStage[kind]
  const pages = [
    {
      name: 'first',
      expected: [],
      end: inspected[cap - 1]!,
      submissionRows: cap,
      artifacts: cap,
      notices: 0,
      sort: 0,
    },
    {
      name: 'history-continuation',
      expected: [],
      end: inspected[2 * cap - 1]!,
      submissionRows: cap,
      artifacts: cap,
      notices: 0,
      sort: 0,
    },
    {
      name: 'history-tail',
      expected: [],
      end: inspected[3 * cap - 1]!,
      submissionRows: cap,
      artifacts: cap,
      notices: 0,
      sort: 0,
    },
    {
      name: 'dense',
      expected: pending.slice(0, pageSize),
      end: pending[pageSize - 1]!,
      // Hosted custom plans use a bitmap heap scan, so the sort reads all 201 remaining
      // candidates before the lookahead limit. The capped query in the representative A/B
      // and the hosted generic plans use an ordered index scan that stops at 101.
      submissionRows: 201,
      genericSubmissionRows: 101,
      artifacts: 0,
      notices: 101,
      sort: 201,
    },
    {
      name: 'continuation',
      expected: pending.slice(pageSize, 2 * pageSize),
      end: pending[2 * pageSize - 1]!,
      submissionRows: 101,
      artifacts: 0,
      notices: 101,
      sort: 101,
    },
  ]
  const artifact =
    kind === 'appeal'
      ? 'copyright_notice_appeal_recommendations'
      : 'copyright_notice_submission_guidance'
  const indexName =
    kind === 'appeal'
      ? 'idx_copyright_notice_submissions__appeal_dispatch'
      : 'idx_copyright_notice_submissions__guidance_dispatch'
  for (const [index, page] of pages.entries()) {
    const scenario = `copyright-agent-dispatch-${kind}-${page.name}`
    const previous = pages[index - 1]
    const after = encodeCursor({ id: previous?.end ?? fixture.startAfterId })
    registerScenarioContract(scenario, {
      seededRows: fixture.seededRows,
      expectations: [
        { kind: 'queryBinds', token: 'LIMIT LEAST' },
        { kind: 'usesIndexes', indexes: [indexName] },
        {
          kind: 'maxProcessedRows',
          relation: 'copyright_notice_submissions',
          max: page.submissionRows,
          maxByPlanCacheMode: {
            force_generic_plan: page.genericSubmissionRows ?? page.submissionRows,
          },
        },
        { kind: 'maxProcessedRows', relation: 'copyright_notices', max: page.notices },
        { kind: 'maxProcessedRows', relation: artifact, max: page.artifacts },
        { kind: 'maxInputRows', nodeType: 'Sort', max: page.sort },
      ],
    })
    await runAndCapture(
      scenario,
      async () => {
        const result = await getPendingCopyrightAgentDispatches({
          kind,
          after,
          limit: pageSize,
          query: transaction,
        })
        assert.deepEqual(
          result.results,
          page.expected.map(submissionId => ({ kind, submissionId })),
        )
        assert.deepEqual(result.page_info, {
          has_next_page: true,
          start_cursor: page.expected.length ? encodeCursor({ id: page.expected[0]! }) : null,
          end_cursor: encodeCursor({ id: page.end }),
        })
      },
      page.name,
      operation,
      { exactCapturedNames: [operation], transaction },
    )
  }
}
