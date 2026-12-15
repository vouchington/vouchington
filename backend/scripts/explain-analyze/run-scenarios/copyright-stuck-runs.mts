import assert from 'node:assert/strict'
import { beginTransaction, write, type TransactionQuery } from '@data-stores/psql'
import {
  expireStuckCopyrightAppealRecommendationRunPage,
  expireStuckCopyrightEmailRecommendationRunPage,
  expireStuckCopyrightSubmissionGuidanceRunPage,
} from '@services/copyright-notices/expire-stuck-runs'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import { seedCopyrightStuckRuns } from '../seed-data/copyright-stuck-runs.mts'

// The three copyright page sizes share the 500-row hard cap in stuck-run-expiry.mts.
const PAGE_SIZE = 500

const scenarios = [
  {
    kind: 'email',
    id: 'copyright-stuck-email-runs-at-cap',
    relation: 'copyright_notice_email_intake_recommendation_identities',
    index: 'idx_cpyrght_ntc_eml_intk_rcmmndtn_idntts__active_id',
    queryName: 'expireStuckCopyrightEmailRecommendationRuns',
    expire: expireStuckCopyrightEmailRecommendationRunPage,
  },
  {
    kind: 'appeal',
    id: 'copyright-stuck-appeal-runs-at-cap',
    relation: 'copyright_notice_appeal_recommendations',
    index: 'idx_cpyrght_ntc_appl_rcmmndtns__active_id',
    queryName: 'expireStuckCopyrightAppealRecommendationRuns',
    expire: expireStuckCopyrightAppealRecommendationRunPage,
  },
  {
    kind: 'guidance',
    id: 'copyright-stuck-guidance-runs-at-cap',
    relation: 'copyright_notice_submission_guidance',
    index: 'idx_copyright_notice_submission_guidance__active_id',
    queryName: 'expireStuckCopyrightSubmissionGuidanceRuns',
    expire: expireStuckCopyrightSubmissionGuidanceRunPage,
  },
] as const

type RunRelation = (typeof scenarios)[number]['relation']

async function readRunStatuses(
  transaction: TransactionQuery,
  relation: RunRelation,
  ids: readonly string[],
) {
  return (
    await transaction<{ id: string; status: string }>(
      `/* readCopyrightStuckRunFixtureStatuses */
       SELECT id, status FROM ${relation} WHERE id = ANY($1::uuid[]) ORDER BY id`,
      [ids],
    )
  ).rows
}

export async function runCopyrightStuckRunCapacityScenarios(): Promise<void> {
  for (const scenario of scenarios) {
    await runCopyrightStuckRunCapacityScenario(scenario)
  }
}

async function runCopyrightStuckRunCapacityScenario(scenario: (typeof scenarios)[number]) {
  const relation = scenario.relation
  try {
    await using transaction = await beginTransaction()
    const fixture = await seedCopyrightStuckRuns(transaction, scenario.kind, PAGE_SIZE)
    await transaction(`/* analyzeCopyrightStuckRunFixture */ ANALYZE ${relation}`)
    const survivors = [fixture.nextId, ...fixture.survivorIds]
    const before = await readRunStatuses(transaction, relation, survivors)
    assert.equal(before.length, survivors.length)
    assert.equal(before.find(row => row.id === fixture.nextId)?.status, 'active')
    assert(before.some(row => row.id > fixture.cutoffId && row.status === 'active'))
    assert(before.some(row => row.id < fixture.cutoffId && row.status === 'expired'))
    assert(before.some(row => row.id < fixture.cutoffId && row.status === 'succeeded'))
    registerScenarioContract(scenario.id, {
      seededRows: { [relation]: fixture.seededRows },
      expectations: [
        { kind: 'queryBinds', token: 'LIMIT' },
        { kind: 'usesIndexes', indexes: [scenario.index], noSort: true },
        // The update side reads the 601 active rows and updates the selected 500.
        { kind: 'maxProcessedRows', relation, max: 1_601 },
        ...(scenario.kind === 'email'
          ? [
              {
                kind: 'boundedIndexRead' as const,
                relation,
                index: scenario.index,
                keys: ['id'],
                ctePagedWrite: {
                  cte: 'candidates',
                  operation: 'Update' as const,
                  targetIndex: 'copyright_notice_email_intake_recommendation_identities_pkey',
                  targetIndexes: [
                    'copyright_notice_email_intake_recommendation_identities_pkey',
                    scenario.index,
                  ],
                  targetKey: 'id',
                  candidateBound: 'lt' as const,
                },
              },
            ]
          : []),
      ],
    })
    await runAndCapture(
      scenario.id,
      async () => {
        await transaction('/* saveCopyrightStuckRunCapacityPage */ SAVEPOINT stuck_run_capture')
        assert.equal(
          await scenario.expire(fixture.cutoffId, PAGE_SIZE, undefined, { query: transaction }),
          PAGE_SIZE,
        )
        assert.deepEqual(
          await readRunStatuses(transaction, relation, fixture.firstIds),
          fixture.firstIds.toSorted().map(id => ({ id, status: 'failed' })),
        )
        assert.deepEqual(await readRunStatuses(transaction, relation, survivors), before)
      },
      undefined,
      scenario.queryName,
      {
        transaction,
        afterCapture: async () => {
          await transaction(
            '/* restoreCopyrightStuckRunCapacityPage */ ROLLBACK TO SAVEPOINT stuck_run_capture',
          )
        },
      },
    )
  } finally {
    await write(`/* analyzeCopyrightStuckRunRestoreStats */ ANALYZE ${relation}`)
  }
}
