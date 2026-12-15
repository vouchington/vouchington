import assert from 'node:assert/strict'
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
    await transaction(
      `/* setClassifierSlotRefreshSettings */
       SELECT set_config('voucha.discovery_boost', $1, true),
              set_config('voucha.plus_slots', $2, true),
              set_config('voucha.pro_slots', $3, true)`,
      [String(BOOST), String(PLUS_SLOTS), String(PRO_SLOTS)],
    )
    for (const { id, view, idColumn, score, baseline } of scenarios) {
      registerScenarioContract(id, {
        seededRows: { community_classifier_slots: CLASSIFIER_SLOT_REFRESH_ROWS },
        expectations: [
          slotReadCap,
          {
            kind: 'boundedIndexRead',
            relation: 'community_classifier_slots',
            index: 'community_classifier_slots_user_number_key',
            keys: ['user_id'],
            rangeProbe: { upperBoundKey: 'slot_number', allowSinglePassScan: true },
          },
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
        const boostedIds = ranked
          .filter(row => Number(row[score]) - Number(row[baseline]) === BOOST)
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
      if (!getCompletedScenarioIds().includes(id)) continue
      await continueAfterFailure(id, async () => {
        for (const pass of [results, repeatedResults]) {
          for (const mode of getExplainPlanCacheModes()) {
            const plan = pass.find(
              result => result.scenario_id === id && result.plan_cache_mode === mode,
            )
            assert.ok(plan, `Missing ${id} capture for ${mode}`)
            assertMaxProcessedRows(plan, collectPlanNodes(plan.plan), slotReadCap)
          }
        }
      })
    }
  })
}
