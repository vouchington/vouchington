import { describe, expect, it, vi } from 'vitest'
import type { ExplainResult } from '@vouchington/explain-plan'
import { SHARD_SCENARIO_IDS } from './explain-shards.mts'
import { reportPlanAdvisory } from './plan-advisory.mts'
import { assertRequiredPlanShape } from './plan-gates.mts'
import { registerScenarioContract } from './plan-expectations.mts'
import {
  assertSampleContributors,
  findStaleSampleBaseline,
  findUncoveredOverflows,
} from './statistics-sample-baseline.mts'
import {
  findSampleOverflows,
  gatedRelationReads,
  MissingStatisticsError,
  type RelationRead,
  type RelationStatistics,
} from './statistics-sample-guard.mts'

const read: RelationRead = {
  relation: 'copyright_notices',
  table: 'copyright_notices',
  conditions: '(status = $1)',
}
const stats = (reltuples: number, statusTarget: number): RelationStatistics => ({
  relation: 'copyright_notices',
  reltuples,
  columnTargets: { status: statusTarget, id: -1 },
})

function capturedPlan(
  scenario: string,
  node: Record<string, unknown>,
  root = 'Result',
): ExplainResult {
  return {
    name: scenario,
    scenario_id: scenario,
    query_text: scenario,
    plan: { Plan: { 'Node Type': root, 'Actual Rows': 1, 'Actual Loops': 1, Plans: [node] } },
    execution_time_ms: 1,
    planning_time_ms: 1,
    timestamp: '2026-01-01T00:00:00.000Z',
  }
}

describe('bounded index reads', () => {
  it('requires the page limit directly above the owner scan and the cursor in its index condition', () => {
    const scenario = 'landing-page-candidates-heavy-cursor'
    const relation = 'user_landing_page_candidates'
    const index = 'idx_user_landing_page_candidates__user_order'
    registerScenarioContract(scenario, {
      expectations: [
        { kind: 'maxProcessedRows', relation, max: 150 },
        {
          kind: 'boundedIndexRead',
          relation,
          index,
          keys: ['user_id'],
          page: { after: ['tier_sort', 'position_sort', 'source_sort_key'] },
        },
      ],
    })
    const seek = 'ROW(tier_sort, position_sort, source_sort_key) > ROW($2, $3, $4)'
    const scan = {
      'Node Type': 'Index Scan',
      'Relation Name': relation,
      'Index Name': index,
      'Index Cond': `((user_id = $1) AND (${seek}))`,
      'Actual Rows': 101,
      'Actual Loops': 1,
    }
    expect(gatedRelationReads(capturedPlan(scenario, scan, 'Limit'))).toEqual([])
    const sort = { 'Node Type': 'Sort', Plans: [scan] }
    expect(() => gatedRelationReads(capturedPlan(scenario, sort, 'Limit'))).toThrow(
      'directly under Limit',
    )
    const filtered = { ...scan, 'Index Cond': '(user_id = $1)', Filter: seek }
    expect(() => gatedRelationReads(capturedPlan(scenario, filtered, 'Limit'))).toThrow(
      'cursor seek',
    )
  })

  it('exempts only the relation with a verified bounded index read', () => {
    const scenario = 'rss-ingest-existing-items-at-cap'
    const relation = 'rss_feed_item_guids'
    const index = 'rss_feed_item_guids_url_hostname_id_guid_id_key'
    registerScenarioContract(scenario, {
      expectations: [
        { kind: 'maxProcessedRows', relation, max: 2 },
        { kind: 'boundedIndexRead', relation, index, keys: ['url_hostname_id', 'guid'] },
        { kind: 'maxProcessedRows', relation: 'rss_feed_items', max: 1 },
      ],
    })
    const guidScan = {
      'Node Type': 'Index Only Scan',
      'Relation Name': relation,
      'Index Name': index,
      'Actual Rows': 1,
      'Actual Loops': 1,
      'Index Cond': '((url_hostname_id = $1) AND (guid = $2))',
    }
    const result = capturedPlan(scenario, {
      'Node Type': 'Nested Loop',
      Plans: [guidScan, { 'Node Type': 'Index Scan', 'Relation Name': 'rss_feed_items' }],
    })
    expect(gatedRelationReads(result).map(entry => entry.table)).toEqual(['rss_feed_items'])
    for (const [mode, hostname, batch] of [
      ['force_custom_plan', "'00000000-0000-0000-0000-000000000001'::uuid", "'{one,two}'::text[]"],
      ['force_generic_plan', '$1', '$2'],
    ] as const) {
      const capture = { ...result, plan_cache_mode: mode }
      const guid = `(guid = ANY (${batch}))`
      guidScan['Index Cond'] = guid
      expect(() => assertRequiredPlanShape(capture)).toThrow('url_hostname_id')
      expect(() => gatedRelationReads(capture)).toThrow('url_hostname_id')
      guidScan['Index Cond'] = `((url_hostname_id = ${hostname}) AND ${guid})`
      expect(() => assertRequiredPlanShape(capture)).not.toThrow()
      expect(gatedRelationReads(capture).map(entry => entry.table)).toEqual(['rss_feed_items'])
    }
    guidScan['Index Name'] = 'another_index'
    expect(() => gatedRelationReads(result)).toThrow('Index Only Scan another_index')
  })

  it('requires the bounded index and still caps all rows from the relation', () => {
    const scenario = 'rss-item-feed-hydration-at-cap'
    const relation = 'rss_feed_item_guids'
    const index = 'rss_feed_item_guids_pkey'
    registerScenarioContract(scenario, {
      expectations: [
        { kind: 'maxProcessedRows', relation, max: 3 },
        { kind: 'boundedIndexRead', relation, index, keys: ['id'] },
      ],
    })
    const scan = {
      'Node Type': 'Index Only Scan',
      'Relation Name': relation,
      'Index Name': index,
      'Index Cond': '(id = requested.id)',
      'Actual Rows': 1,
      'Actual Loops': 2,
    }
    const otherScan = { ...scan, 'Index Name': 'another_index' }
    const assertPlan = (...nodes: Record<string, unknown>[]) =>
      assertRequiredPlanShape(capturedPlan(scenario, { 'Node Type': 'Append', Plans: nodes }))

    expect(() => assertPlan(scan)).not.toThrow()
    for (const condition of [
      "(id = ANY ('{00000000-0000-0000-0000-000000000001}'::uuid[]))",
      '(id = ANY ($1))',
    ])
      expect(() => assertPlan({ ...scan, 'Index Cond': condition })).not.toThrow()
    expect(() => assertPlan({ ...scan, 'Index Cond': undefined })).toThrow(index)
    for (const condition of ['(id >= $1)', '(other_id = requested.id)', '(id = ANY (outer.ids))'])
      expect(() => assertPlan({ ...scan, 'Index Cond': condition })).toThrow(index)
    expect(() => assertPlan(scan, { ...otherScan, 'Actual Loops': 1 })).toThrow(index)
    expect(() => assertPlan(scan, otherScan)).toThrow('processed 4 rows')
  })

  it('requires a relation-wide cap alongside a bounded index check', () => {
    expect(() =>
      registerScenarioContract('rss-ingest-identities-at-cap', {
        expectations: [
          {
            kind: 'boundedIndexRead',
            relation: 'rss_feed_item_guids',
            index: 'rss_feed_item_guids_pkey',
            keys: ['id'],
          },
        ],
      }),
    ).toThrow('maxProcessedRows')
  })
})

describe('findSampleOverflows', () => {
  it('accepts a table at the sample limit', () => {
    expect(findSampleOverflows([read], [stats(30_000, -1)], 100)).toEqual([])
  })

  it('rejects a table over the limit and names the sample size', () => {
    const [overflow] = findSampleOverflows([read], [stats(42_154, -1)], 100)
    expect(overflow).toMatchObject({ reltuples: 42_154, sampleLimit: 30_000 })
  })

  it('fails a gated read with no statistics row instead of skipping it', () => {
    expect(() => findSampleOverflows([read], [], 100)).toThrow(MissingStatisticsError)
  })

  it('accepts an oversized table whose gated column target covers it', () => {
    expect(findSampleOverflows([read], [stats(42_154, 200)], 100)).toEqual([])
  })

  it('rejects an oversized table whose gated column target is still too low', () => {
    const [overflow] = findSampleOverflows([read], [stats(42_154, 120)], 100)
    expect(overflow?.uncoveredColumns).toEqual(['status'])
  })

  it('rejects an oversized table with no identifiable gated column', () => {
    const [overflow] = findSampleOverflows([{ ...read, conditions: '' }], [stats(42_154, 200)], 100)
    expect(overflow?.uncoveredColumns).toEqual([])
  })
})

describe('findUncoveredOverflows', () => {
  const overflow = (reltuples: number) => ({
    relation: 'topics',
    table: 'topics',
    reltuples,
    sampleLimit: 30_000,
    uncoveredColumns: [],
  })

  it('fails a table missing from the baseline', () => {
    const [found] = findUncoveredOverflows([overflow(42_000)], {})
    expect(found?.recorded).toBeUndefined()
    expect(found?.overflow).toMatchObject({ table: 'topics', reltuples: 42_000 })
  })

  it('accepts a recorded table within 10% growth', () => {
    expect(findUncoveredOverflows([overflow(46_200)], { topics: 42_000 })).toEqual([])
  })

  it('fails a recorded table that grew more than 10%', () => {
    expect(findUncoveredOverflows([overflow(46_201)], { topics: 42_000 })[0]?.recorded).toBe(42_000)
  })
})

describe('findStaleSampleBaseline', () => {
  it('checks all tables on full runs, including those shared across every shard', () => {
    expect(findStaleSampleBaseline([], [])).toContain('posts')
  })

  it('accepts an overflow seen in either capture', () => {
    const observed = {
      ...capturedPlan('example', {}),
      sample_overflow_rows: {
        copyright_notices: 42_000,
        post_topic_alias_sources: 62_561,
        rss_feed_item_categories: 57_450,
      },
    }
    expect(findStaleSampleBaseline([observed], [], ['copyright-recovery'])).toEqual([])
    expect(findStaleSampleBaseline([], [observed], ['copyright-recovery'])).toEqual([])
  })

  it('checks only tables with every contributor completed', () => {
    expect(findStaleSampleBaseline([], [], ['copyright-recovery'])).toEqual([
      'copyright_notices',
      'post_topic_alias_sources',
      'rss_feed_item_categories',
    ])
    expect(findStaleSampleBaseline([], [], ['copyright-recovery', 'posts-moderation'])).toContain(
      'agent_moderations',
    )
  })

  it('skips reading captures when no table is covered', () => {
    const unread: ExplainResult[] = []
    Object.defineProperty(unread, 0, {
      get() {
        throw new Error('Unexpected capture read')
      },
    })
    expect(findStaleSampleBaseline(unread, unread, ['hn-scale'])).toEqual([])
  })
})

describe('sample contributor advisories', () => {
  it('reports an unlisted overflow shard in the repeated capture without failing analysis', () => {
    using diagnostic = vi.spyOn(console, 'error').mockImplementation(() => {})
    const observed = {
      ...capturedPlan(SHARD_SCENARIO_IDS['feeds-search'][0], {}),
      sample_overflow_rows: { copyright_notices: 42_000 },
    }
    reportPlanAdvisory(() => assertSampleContributors([], [observed]))
    expect(diagnostic).toHaveBeenCalledWith(
      expect.stringMatching(
        /^EXPLAIN advisory: SAMPLE_CONTRIBUTORS.*copyright_notices: feeds-search/,
      ),
    )
  })

  it('stays quiet when the overflowing table has no contributor list', () => {
    const observed = {
      ...capturedPlan(SHARD_SCENARIO_IDS['feeds-search'][0], {}),
      sample_overflow_rows: { unlisted_table: 42_000 },
    }
    expect(() => assertSampleContributors([observed], [])).not.toThrow()
  })

  it('stays quiet when the overflowing shard matches the contributor list', () => {
    const observed = {
      ...capturedPlan(SHARD_SCENARIO_IDS['copyright-recovery'][0], {}),
      sample_overflow_rows: { copyright_notices: 42_000 },
    }
    expect(() => assertSampleContributors([observed], [observed])).not.toThrow()
  })
})
