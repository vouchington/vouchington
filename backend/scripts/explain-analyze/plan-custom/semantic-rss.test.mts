import type { ExplainResult } from '@vouchington/explain-plan'
import {
  getRssFeedItemsWorkLimit,
  SEMANTIC_RSS_ITEM_CANDIDATE_LIMIT,
} from '@services/rss-feed-items/work-limits'
import { describe, expect, it } from 'vitest'
import { assertSemanticRssSearchPlan } from './semantic-rss.mts'

function buildRssPlanResult(
  overrides: {
    candidateNode?: Record<string, unknown>
    scanNode?: Record<string, unknown>
    extraPlanNodes?: Record<string, unknown>[]
  } = {},
): ExplainResult {
  return {
    name: 'searchRssFeedItemsBySemantic',
    scenario_id: 'rss-feed-items-search-semantic-cursor',
    plan_cache_mode: 'force_generic_plan',
    query_text: 'semantic RSS search plan fixture',
    execution_time_ms: 1.5,
    planning_time_ms: 0.2,
    timestamp: '2026-01-01T00:00:00.000Z',
    plan: {
      Plan: {
        'Node Type': 'Limit',
        Plans: [
          {
            'Node Type': 'Limit',
            'Subplan Name': 'CTE semantic_nearest',
            'Actual Rows': SEMANTIC_RSS_ITEM_CANDIDATE_LIMIT,
            Plans: [
              {
                'Node Type': 'Index Scan',
                'Relation Name': 'rss_feed_items',
                'Index Name': 'idx_rss_feed_items__gemini_embedding_2_embedding',
                'Actual Rows': SEMANTIC_RSS_ITEM_CANDIDATE_LIMIT,
                'Actual Loops': 1,
                'Order By': '(gemini_embedding_2_embedding <=> ($1)::halfvec)',
                Filter: '((gemini_embedding_2_embedding <=> ($1)::halfvec) < $2)',
                ...overrides.scanNode,
              },
            ],
            ...overrides.candidateNode,
          },
          ...(overrides.extraPlanNodes ?? []),
        ],
      },
    },
  }
}

describe('semantic RSS plan gate', () => {
  const cutoff = '((gemini_embedding_2_embedding <=> $1) < $2)'
  const subplanPredicates = [
    '(SubPlan 2)',
    'EXISTS(SubPlan 1)',
    '(ANY (url_id = (hashed SubPlan 2).col1))',
    '(InitPlan 3).col1',
  ]

  it.each([
    "((gemini_embedding_2_embedding <=> '[1,0]'::halfvec) < '0.4'::double precision)",
    `(${cutoff} AND (deleted_at IS NULL))`,
    ...subplanPredicates.map(predicate => `(${cutoff} AND ${predicate})`),
    `(${cutoff} AND ((deleted_at IS NULL) OR (story_id IS NOT NULL)))`,
    `((${cutoff} AND (deleted_at IS NULL)) OR (${cutoff} AND (story_id IS NOT NULL)))`,
  ])('allows a required cutoff in %s', Filter => {
    expect(() =>
      assertSemanticRssSearchPlan(buildRssPlanResult({ scanNode: { Filter } })),
    ).not.toThrow()
  })

  it.each([
    `(${cutoff} OR (story_id IS NOT NULL))`,
    ...subplanPredicates.map(predicate => `(${cutoff} OR ${predicate})`),
    `((deleted_at IS NULL) AND (${cutoff} OR (story_id IS NOT NULL)))`,
    `(NOT ${cutoff})`,
    `(${cutoff} OR)`,
    '((gemini_embedding_2_embedding <=> $1) < other_distance)',
  ])('rejects a filter without a provably required cutoff in %s', Filter => {
    expect(() => assertSemanticRssSearchPlan(buildRssPlanResult({ scanNode: { Filter } }))).toThrow(
      'distance cutoff below the candidate Limit',
    )
  })

  it('allows rejected rows within the scan budget and bounds CTE output separately', () => {
    const budget = getRssFeedItemsWorkLimit('semantic_rss_item_max_scan_tuples')
    expect(() =>
      assertSemanticRssSearchPlan(
        buildRssPlanResult({
          scanNode: { 'Rows Removed by Filter': budget - SEMANTIC_RSS_ITEM_CANDIDATE_LIMIT },
        }),
      ),
    ).not.toThrow()
    expect(() =>
      assertSemanticRssSearchPlan(
        buildRssPlanResult({
          scanNode: { 'Rows Removed by Filter': budget - SEMANTIC_RSS_ITEM_CANDIDATE_LIMIT + 1 },
        }),
      ),
    ).toThrow(`processed ${budget + 1} rows from rss_feed_items`)
    expect(() =>
      assertSemanticRssSearchPlan(
        buildRssPlanResult({
          candidateNode: { 'Actual Rows': SEMANTIC_RSS_ITEM_CANDIDATE_LIMIT + 1 },
        }),
      ),
    ).toThrow('bounded semantic_nearest prefix')
  })

  it('requires the distance cutoff on the index scan below the candidate limit', () => {
    expect(() =>
      assertSemanticRssSearchPlan(
        buildRssPlanResult({
          scanNode: { Filter: '(deleted_at IS NULL)' },
          extraPlanNodes: [{ 'Node Type': 'CTE Scan', Filter: '(embedding_distance < $2)' }],
        }),
      ),
    ).toThrow('distance cutoff below the candidate Limit')
  })
})
