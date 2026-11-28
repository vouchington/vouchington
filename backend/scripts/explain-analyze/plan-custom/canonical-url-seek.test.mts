import { describe, expect, it } from 'vitest'
import type { ExplainResult, PlanNode } from '@vouchington/explain-plan'
import { assertCanonicalUrlIdSeek } from './canonical-url-seek.mts'

function buildResult(
  urlNodes: PlanNode[],
  planCacheMode: 'force_custom_plan' | 'force_generic_plan' = 'force_generic_plan',
): ExplainResult {
  return {
    name: `getPostIdsByUrlIds:${planCacheMode}`,
    scenario_id: 'related-posts-by-url-at-cap',
    capture_index: 0,
    plan_cache_mode: planCacheMode,
    query_text: 'canonical url seek fixture',
    execution_time_ms: 1,
    planning_time_ms: 1,
    timestamp: '2026-11-28T00:00:00.000Z',
    plan: {
      Plan: {
        'Node Type': 'Subquery Scan',
        'Actual Rows': 400,
        'Actual Loops': 1,
        Plans: urlNodes,
      },
    },
  }
}

describe('assertCanonicalUrlIdSeek', () => {
  it.each(['force_custom_plan', 'force_generic_plan'] as const)(
    'accepts a single Index Only Scan on idx_urls__id__canonical_url_id seeking id = ANY(...) in %s',
    mode => {
      const indexCond = mode === 'force_generic_plan' ? '(id = ANY ($1))' : "(id = ANY ('{}'))"
      expect(() =>
        assertCanonicalUrlIdSeek(
          buildResult(
            [
              {
                'Node Type': 'Index Only Scan',
                'Relation Name': 'urls',
                'Index Name': 'idx_urls__id__canonical_url_id',
                'Index Cond': indexCond,
                'Actual Rows': 50,
                'Actual Loops': 1,
              },
            ],
            mode,
          ),
        ),
      ).not.toThrow()
    },
  )

  it('rejects walking idx_urls__canonical_url_id__id on non-leading id', () => {
    expect(() =>
      assertCanonicalUrlIdSeek(
        buildResult([
          {
            'Node Type': 'Index Only Scan',
            'Relation Name': 'urls',
            'Index Name': 'idx_urls__canonical_url_id__id',
            'Index Cond': '(id = ANY ($1))',
            'Actual Rows': 50,
            'Actual Loops': 1,
          },
        ]),
      ),
    ).toThrow('idx_urls__id__canonical_url_id')
  })

  it('rejects falling back to urls_pkey with a residual canonical_url_id filter', () => {
    expect(() =>
      assertCanonicalUrlIdSeek(
        buildResult([
          {
            'Node Type': 'Index Scan',
            'Relation Name': 'urls',
            'Index Name': 'urls_pkey',
            'Index Cond': '(id = ANY ($1))',
            Filter: '(canonical_url_id IS NOT NULL)',
            'Actual Rows': 50,
            'Actual Loops': 1,
          },
        ]),
      ),
    ).toThrow('idx_urls__id__canonical_url_id')
  })

  it('rejects scanning urls twice across canonical_urls and link_posts', () => {
    const validNode: PlanNode = {
      'Node Type': 'Index Only Scan',
      'Relation Name': 'urls',
      'Index Name': 'idx_urls__id__canonical_url_id',
      'Index Cond': '(id = ANY ($1))',
      'Actual Rows': 50,
      'Actual Loops': 1,
    }
    expect(() => assertCanonicalUrlIdSeek(buildResult([validNode, validNode]))).toThrow(
      'scanned urls 2 times',
    )
  })

  it('rejects a residual filter even on idx_urls__id__canonical_url_id', () => {
    expect(() =>
      assertCanonicalUrlIdSeek(
        buildResult([
          {
            'Node Type': 'Index Only Scan',
            'Relation Name': 'urls',
            'Index Name': 'idx_urls__id__canonical_url_id',
            'Index Cond': '(id = ANY ($1))',
            Filter: '(canonical_url_id IS NOT NULL)',
            'Actual Rows': 50,
            'Actual Loops': 1,
          },
        ]),
      ),
    ).toThrow('no residual filter')
  })
})
