import assert from 'node:assert/strict'
import { beginTransaction } from '@data-stores/psql'
import { processTopicMergeCompatibilityPage } from '@services/topics/merge-preflight-pages'
import { getTopicMergeWorkLimit } from '@services/topics/merge-work-limits'
import { registerScenarioContract, type PlanExpectation } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import { seedTopicMergePreflightCapacityFixture } from '../seed-data/topic-merge-preflight-capacity.mts'
import { REFERRAL_LINK_FIRST_PAGE_TOMBSTONES } from '../seed-data/topic-merge-preflight-references.mts'
import { runTopicMergePriorityPreflightCapacity } from './topic-merge-priority-preflight-capacity.mts'

const COMPATIBILITY_GATES = [
  {
    relation: 'user_referral_program_links',
    index: 'idx_user_referral_program_links__topic__id',
    // Page-1 source rows plus live destination probes (tombstones skipped by One-Time Filter).
    firstMax: (limit: number) => limit * 2 - REFERRAL_LINK_FIRST_PAGE_TOMBSTONES,
    // Page 2 is a full live page (64 source rows + 64 live destination probes = 128).
    continuationMax: (limit: number) => limit * 2,
  },
  {
    relation: 'individual_rewards_program_point_valuations',
    index: 'idx_indvdl_rwrds_prgrm_pnt_vltns__topic_individual',
    firstMax: (limit: number) => limit + 1,
    continuationMax: () => 2,
  },
  {
    relation: 'retailer_countries',
    index: 'retailer_countries_pkey',
    firstMax: (limit: number) => limit + 1,
    continuationMax: () => 2,
  },
  {
    relation: 'referral_program_topic_link_validation_rule_sets',
    index: 'referral_program_topic_link_validation_rule_sets_pkey',
    firstMax: (limit: number) => limit + 1,
    continuationMax: () => 2,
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
          max: gate.continuationMax(limit),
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
            secondCursor: fixture.orderedLinkIds[limit * 2 - 1]!,
            secondHasMore: true,
          },
          {
            position: 2,
            source: fixture.rewSource,
            destination: fixture.rewDestination,
            firstCursor: fixture.srcIndividuals[limit - 1]!,
            secondCursor: fixture.srcIndividuals[limit]!,
            secondHasMore: false,
          },
          {
            position: 3,
            source: fixture.retSource,
            destination: fixture.retDestination,
            firstCursor: fixture.srcCountries[limit - 1]!,
            secondCursor: fixture.srcCountries[limit]!,
            secondHasMore: false,
          },
          {
            position: 4,
            source: fixture.refSource,
            destination: fixture.refDestination,
            firstCursor: fixture.srcRuleSets[limit - 1]!,
            secondCursor: fixture.srcRuleSets[limit]!,
            secondHasMore: false,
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
            hasMore: item.secondHasMore,
            cursor: item.secondCursor,
            errorCode: 'topic_merge_reference_conflict',
          })
        }
        await query.rollback()
      },
      undefined,
      [
        'processTopicMergeCompatibilityPage references first',
        'processTopicMergeCompatibilityPage references continuation',
      ],
    )

    await runTopicMergePriorityPreflightCapacity({
      limit,
      operationId: fixture.operationId,
      prioSource: fixture.prioSource,
      prioDestination: fixture.prioDestination,
      prioSourceObjects: fixture.prioSourceObjects,
      prioDestinationObjects: fixture.prioDestinationObjects,
      priorityTopicIds: fixture.priorityTopicIds,
    })
  } finally {
    await fixture.cleanup()
  }
}
