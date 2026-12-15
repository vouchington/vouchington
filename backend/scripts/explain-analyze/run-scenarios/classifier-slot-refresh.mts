import assert from 'node:assert/strict'
import type { TransactionQuery } from '@data-stores/psql'
import { collectPlanNodes } from '@vouchington/explain-plan'
import { repeatedResults, results } from '../capture-results.mts'
import { registerScenarioContract } from '../plan-expectations.mts'
import { assertMaxProcessedRows } from '../plan-max-processed-rows.mts'
import {
  getCompletedScenarioIds,
  getExplainPlanCacheModes,
  runAndCapture,
} from '../run-support.mts'
import { continueAfterFailure } from '../scenario-failures.mts'
import {
  CLASSIFIER_SLOT_REFRESH_ROWS,
  seedClassifierSlotRefresh,
  SLOTS_PER_OWNER,
} from '../seed-data/classifier-slot-refresh.mts'
import { communitySearchTrendingId } from '../seed-data/community-search-trending.mts'
import { withRollbackFixture } from './rollback-fixture.mts'

const BOOST = 3
const PLUS_SLOTS = 2
const PRO_SLOTS = 5
const slotReadCap = {
  kind: 'maxProcessedRows',
  relation: 'community_classifier_slots',
  // One outer pass plus the sum of the six prefixes per owner.
  max: CLASSIFIER_SLOT_REFRESH_ROWS * (1 + (SLOTS_PER_OWNER + 1) / 2),
} as const
const disabledSlotReadCap = {
  kind: 'maxProcessedRows',
  relation: 'community_classifier_slots',
  max: 0,
} as const
const scenarios = [
  {
    id: 'mv-trending-communities-refresh-classifier-slots',
    view: 'mv_trending_communities',
    idColumn: 'id',
    score: 'rank_score',
    baseline: 'trending_score',
  },
  {
    id: 'mv-community-search-counts-refresh-classifier-slots',
    view: 'mv_community_search_counts',
    idColumn: 'community_id',
    score: 'discovery_score',
    baseline: 'member_count',
  },
] as const

export async function runClassifierSlotRefreshScenarios(): Promise<void> {
  await withRollbackFixture(async transaction => {
    await seedClassifierSlotRefresh(transaction)
    for (const boost of [0, BOOST]) {
      await transaction(
        `/* setClassifierSlotRefreshSettings */
         SELECT set_config('voucha.discovery_boost', $1, true),
                set_config('voucha.plus_slots', $2, true),
                set_config('voucha.pro_slots', $3, true)`,
        [String(boost), String(PLUS_SLOTS), String(PRO_SLOTS)],
      )
      for (const scenario of scenarios) {
        await captureClassifierSlotRefresh(transaction, scenario, boost)
      }
    }
  })
}

async function captureClassifierSlotRefresh(
  transaction: TransactionQuery,
  scenario: (typeof scenarios)[number],
  boost: number,
): Promise<void> {
  const { id: enabledId, view, idColumn, score, baseline } = scenario
  const id = boost === 0 ? `${enabledId}-disabled` : enabledId
  const cap = boost === 0 ? disabledSlotReadCap : slotReadCap
  registerScenarioContract(id, {
    seededRows: { community_classifier_slots: CLASSIFIER_SLOT_REFRESH_ROWS },
    expectations: [
      cap,
      ...(boost > 0
        ? [
            {
              kind: 'boundedIndexRead' as const,
              relation: 'community_classifier_slots',
              index: 'community_classifier_slots_user_number_key',
              keys: ['user_id'],
              rangeProbe: { upperBoundKey: 'slot_number', allowSinglePassScan: true },
            },
          ]
        : []),
    ],
    ...(view === 'mv_trending_communities'
      ? { crossPartition: { posts: 'The post id window defines the rolling trend window.' } }
      : {}),
  })
  const { rows } = await transaction<{ definition: string }>(
    '/* explainClassifierSlotRefreshDefinition */ SELECT pg_get_viewdef($1::regclass) AS definition',
    [view],
  )
  const definition = rows[0]?.definition
  assert.ok(definition, `Missing materialized view ${view}`)
  await runAndCapture(id, async () => {
    const { rows: ranked } = await transaction<Record<string, string | number>>(
      `/* ${id} */ ${definition}`,
    )
    if (boost === 0) {
      assert.ok(ranked.length > 0, `${view} ranked communities`)
      assert.ok(
        ranked.every(row => Number(row[score]) === Number(row[baseline])),
        `${view} scores must equal the baseline when boost is disabled`,
      )
      return
    }
    const boostedIds = ranked
      .filter(row => Number(row[score]) - Number(row[baseline]) === boost)
      .map(row => row[idColumn])
    const eligibleIds = [
      ...Array.from({ length: PLUS_SLOTS }, (_, index) => communitySearchTrendingId(index)),
      ...Array.from({ length: PRO_SLOTS }, (_, index) =>
        communitySearchTrendingId(SLOTS_PER_OWNER + index),
      ),
    ]
    assert.equal(boostedIds.length, eligibleIds.length, `${view} boosted community count`)
    assert.deepEqual(new Set(boostedIds), new Set(eligibleIds), `${view} boosted communities`)
  })
  if (!getCompletedScenarioIds().includes(id)) return
  // The plan contract reports advisories. Enforce the slot read cap on both capture passes.
  await continueAfterFailure(id, async () => {
    for (const pass of [results, repeatedResults]) {
      for (const mode of getExplainPlanCacheModes()) {
        const plan = pass.find(
          result => result.scenario_id === id && result.plan_cache_mode === mode,
        )
        assert.ok(plan, `Missing ${id} capture for ${mode}`)
        assertMaxProcessedRows(plan, collectPlanNodes(plan.plan), cap)
      }
    }
  })
}
