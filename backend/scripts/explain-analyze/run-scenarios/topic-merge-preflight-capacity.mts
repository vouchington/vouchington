import assert from 'node:assert/strict'
import { beginTransaction } from '@data-stores/psql'
import { processTopicMergeCompatibilityPage } from '@services/topics/merge-preflight-pages'
import { processTopicMergePriorityPreflightPage } from '@services/topics/merge-priority-preflight'
import { getTopicMergeWorkLimit } from '@services/topics/merge-work-limits'
import { registerScenarioContract, type PlanExpectation } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import { seedTopicMergePreflightCapacityFixture } from '../seed-data/topic-merge-preflight-capacity.mts'

const COMPATIBILITY_GATES = [
  {
    relation: 'user_referral_program_links',
    index: 'idx_user_referral_program_links__topic__id',
    firstMax: (limit: number) => limit * 2,
  },
  {
    relation: 'individual_rewards_program_point_valuations',
    index: 'idx_indvdl_rwrds_prgrm_pnt_vltns__topic_individual',
    firstMax: (limit: number) => limit + 1,
  },
  {
    relation: 'retailer_countries',
    index: 'retailer_countries_pkey',
    firstMax: (limit: number) => limit + 1,
  },
  {
    relation: 'referral_program_topic_link_validation_rule_sets',
    index: 'referral_program_topic_link_validation_rule_sets_pkey',
    firstMax: (limit: number) => limit + 1,
  },
] as const

export async function runTopicMergePreflightCapacityScenarios(): Promise<void> {
  const limit = getTopicMergeWorkLimit('page_size')
  const fixture = await seedTopicMergePreflightCapacityFixture(limit)
  try {
    const compatibilityScenario = 'topic-merge-compatibility-preflight-at-cap'
    const compatibilityExpectations: PlanExpectation[] = [
      ...COMPATIBILITY_GATES.flatMap((gate, idx): PlanExpectation[] => [
        { kind: 'noSeqScan', relation: gate.relation },
        {
          kind: 'usesIndexes',
          indexes: [gate.index],
          queryContains: `FROM ${gate.relation} s`,
          noSort: true,
        },
        {
          kind: 'maxProcessedRows',
          relation: gate.relation,
          max: gate.firstMax(limit),
          captureIndex: idx * 2,
        },
        {
          kind: 'maxProcessedRows',
          relation: gate.relation,
          max: 2,
          captureIndex: idx * 2 + 1,
        },
      ]),
      { kind: 'custom', name: 'topicMergeCompatibilityCursorSeek' },
    ]
    registerScenarioContract(compatibilityScenario, { expectations: compatibilityExpectations })

    await runAndCapture(
      compatibilityScenario,
      async () => {
        await using query = await beginTransaction()
        const cases = [
          {
            position: 1,
            source: fixture.refSource,
            destination: fixture.refDestination,
            firstCursor: fixture.orderedLinkIds[limit - 1]!,
            tailCursor: fixture.orderedLinkIds[limit]!,
          },
          {
            position: 2,
            source: fixture.rewSource,
            destination: fixture.rewDestination,
            firstCursor: fixture.srcIndividuals[limit - 1]!,
            tailCursor: fixture.srcIndividuals[limit]!,
          },
          {
            position: 3,
            source: fixture.retSource,
            destination: fixture.retDestination,
            firstCursor: fixture.srcCountries[limit - 1]!,
            tailCursor: fixture.srcCountries[limit]!,
          },
          {
            position: 4,
            source: fixture.refSource,
            destination: fixture.refDestination,
            firstCursor: fixture.srcRuleSets[limit - 1]!,
            tailCursor: fixture.srcRuleSets[limit]!,
          },
        ] as const
        for (const item of cases) {
          const first = await processTopicMergeCompatibilityPage(
            query,
            item.source,
            item.destination,
            item.position,
            null,
            limit,
          )
          assert.deepEqual(first, { hasMore: true, cursor: item.firstCursor, errorCode: null })
          const continuation = await processTopicMergeCompatibilityPage(
            query,
            item.source,
            item.destination,
            item.position,
            first.cursor,
            limit,
          )
          assert.deepEqual(continuation, {
            hasMore: false,
            cursor: item.tailCursor,
            errorCode: 'topic_merge_reference_conflict',
          })
        }
        await query.rollback()
      },
      undefined,
      'processTopicMergeCompatibilityPage references',
    )

    const priorityScenario = 'topic-merge-priority-preflight-at-cap'
    registerScenarioContract(priorityScenario, {
      expectations: [
        { kind: 'noSeqScan', relation: 'relation__topic__category__topic' },
        { kind: 'usesIndexes', indexes: ['relation__topic__category__topic_pkey'], noSort: true },
        {
          kind: 'maxProcessedRows',
          relation: 'relation__topic__category__topic',
          max: limit,
          captureIndex: 0,
        },
        {
          kind: 'maxProcessedRows',
          relation: 'relation__topic__category__topic',
          max: 6,
          captureIndex: 1,
        },
        { kind: 'custom', name: 'topicMergePriorityCursorSeek' },
      ],
    })

    await runAndCapture(
      priorityScenario,
      async () => {
        await using query = await beginTransaction()
        const first = await processTopicMergePriorityPreflightPage(
          query,
          fixture.operationId,
          [fixture.prioSource, fixture.prioDestination],
          0,
          null,
          null,
          limit,
        )
        assert.deepEqual(first, {
          hasMore: true,
          cursorPageKey: fixture.prioSource,
          cursorRowKey: fixture.prioSourceObjects[limit - 1]!,
          conflict: false,
        })
        const continuation = await processTopicMergePriorityPreflightPage(
          query,
          fixture.operationId,
          [fixture.prioSource, fixture.prioDestination],
          0,
          first.cursorPageKey,
          first.cursorRowKey,
          limit,
        )
        assert.deepEqual(continuation, {
          hasMore: false,
          cursorPageKey: fixture.prioDestination,
          cursorRowKey: fixture.prioDestinationObjects.at(-1)!,
          conflict: false,
        })
        await query.rollback()
      },
      undefined,
      'processTopicMergePriorityPreflightPage raw page',
    )
  } finally {
    await fixture.cleanup()
  }
}
