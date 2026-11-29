import type { ExplainResult } from '@vouchington/explain-plan'
import { describe, expect, it } from 'vitest'
import {
  assertTopicMergeCompatibilityCursorSeek,
  assertTopicMergePriorityCursorSeek,
} from './topic-merge-preflight-cursor.mts'

function planResult({
  scenarioId = 'topic-merge-compatibility-preflight-at-cap',
  captureIndex,
  nodeType = 'Index Only Scan',
  alias = 's_1',
  indexName,
  indexCondition,
  filter,
}: {
  scenarioId?: string
  captureIndex: number
  nodeType?: string
  alias?: string
  indexName: string
  indexCondition: string
  filter?: string
}): ExplainResult {
  return {
    name: `${scenarioId}:force_generic_plan`,
    scenario_id: scenarioId,
    capture_index: captureIndex,
    query_text: `${scenarioId} fixture`,
    plan: {
      Plan: {
        'Node Type': 'Limit',
        Plans: [
          {
            'Node Type': nodeType,
            Alias: alias,
            'Index Name': indexName,
            'Index Cond': indexCondition,
            ...(filter === undefined ? {} : { Filter: filter }),
          },
        ],
      },
    },
    execution_time_ms: 1,
    planning_time_ms: 1,
    timestamp: '2026-11-28T00:00:00.000Z',
  }
}

describe('topic merge compatibility cursor plan gate', () => {
  it.each([
    {
      captureIndex: 0,
      indexName: 'idx_user_referral_program_links__topic__id',
      indexCondition: '(referral_program_topic_id = $1)',
    },
    {
      captureIndex: 1,
      indexName: 'idx_user_referral_program_links__topic__id',
      indexCondition: '((referral_program_topic_id = $1) AND (id > $3))',
    },
    {
      captureIndex: 3,
      indexName: 'idx_indvdl_rwrds_prgrm_pnt_vltns__topic_individual',
      indexCondition: '((rewards_program_topic_id = $1) AND (individual_id > $3))',
    },
    {
      captureIndex: 5,
      indexName: 'retailer_countries_pkey',
      indexCondition: "((retailer_topic_id = $1) AND (country_id > '64'::smallint))",
    },
    {
      captureIndex: 7,
      indexName: 'referral_program_topic_link_validation_rule_sets_pkey',
      indexCondition:
        '((referral_program_topic_id = $1) AND (referral_program_link_validation_rule_set_id > $3))',
    },
  ])(
    'accepts ordered index scan for capture $captureIndex ($indexName)',
    ({ captureIndex, indexName, indexCondition }) => {
      expect(() =>
        assertTopicMergeCompatibilityCursorSeek(
          planResult({ captureIndex, indexName, indexCondition }),
        ),
      ).not.toThrow()
    },
  )

  it('rejects a ROW() comparison on continuation', () => {
    expect(() =>
      assertTopicMergeCompatibilityCursorSeek(
        planResult({
          captureIndex: 1,
          indexName: 'idx_user_referral_program_links__topic__id',
          indexCondition:
            '((ROW(referral_program_topic_id, id) > ROW($1, $3)) AND (referral_program_topic_id = $1))',
        }),
      ),
    ).toThrow('without a ROW() comparison or residual filter')
  })

  it('rejects a generic optional-cursor OR residual filter on continuation', () => {
    expect(() =>
      assertTopicMergeCompatibilityCursorSeek(
        planResult({
          captureIndex: 5,
          indexName: 'retailer_countries_pkey',
          indexCondition: '(retailer_topic_id = $1)',
          filter: '(($3 IS NULL) OR (country_id > ($3)::smallint))',
        }),
      ),
    ).toThrow('must seek retailer_topic_id and country_id > cursor')
  })

  it('rejects any residual filter even alongside a scalar seek', () => {
    expect(() =>
      assertTopicMergeCompatibilityCursorSeek(
        planResult({
          captureIndex: 1,
          indexName: 'idx_user_referral_program_links__topic__id',
          indexCondition: '((referral_program_topic_id = $1) AND (id > $3))',
          filter: '(deleted_at IS NULL)',
        }),
      ),
    ).toThrow('without a ROW() comparison or residual filter')
  })

  it('rejects a residual filter on the first page', () => {
    expect(() =>
      assertTopicMergeCompatibilityCursorSeek(
        planResult({
          captureIndex: 0,
          indexName: 'idx_user_referral_program_links__topic__id',
          indexCondition: '(referral_program_topic_id = $1)',
          filter: '(($3 IS NULL) OR (id > ($3)::uuid))',
        }),
      ),
    ).toThrow('without a residual filter')
  })

  it('ignores destination collision scans aliased as d', () => {
    expect(() =>
      assertTopicMergeCompatibilityCursorSeek(
        planResult({
          captureIndex: 5,
          alias: 'd',
          indexName: 'retailer_countries_pkey',
          indexCondition: '((retailer_topic_id = $2) AND (country_id > $3))',
        }),
      ),
    ).toThrow('must seek retailer_topic_id and country_id > cursor')
  })

  it('rejects a bitmap index scan on continuation', () => {
    expect(() =>
      assertTopicMergeCompatibilityCursorSeek(
        planResult({
          captureIndex: 1,
          nodeType: 'Bitmap Index Scan',
          indexName: 'idx_user_referral_program_links__topic__id',
          indexCondition: '((referral_program_topic_id = $1) AND (id > $3))',
        }),
      ),
    ).toThrow('without a ROW() comparison or residual filter')
  })
})

describe('topic merge priority cursor plan gate', () => {
  it('accepts ordered first-page and continuation index scans', () => {
    expect(() =>
      assertTopicMergePriorityCursorSeek(
        planResult({
          scenarioId: 'topic-merge-priority-preflight-at-cap',
          captureIndex: 0,
          alias: 'p',
          indexName: 'relation__topic__category__topic_pkey',
          indexCondition: '(subject_id = ANY ($1))',
        }),
      ),
    ).not.toThrow()
    expect(() =>
      assertTopicMergePriorityCursorSeek(
        planResult({
          scenarioId: 'topic-merge-priority-preflight-at-cap',
          captureIndex: 1,
          alias: 'p',
          indexName: 'relation__topic__category__topic_pkey',
          indexCondition:
            '((subject_id = ANY ($1)) AND (ROW(subject_id, object_id) > ROW($2, $3)))',
        }),
      ),
    ).not.toThrow()
  })

  it('rejects a residual OR filter on priority continuation', () => {
    expect(() =>
      assertTopicMergePriorityCursorSeek(
        planResult({
          scenarioId: 'topic-merge-priority-preflight-at-cap',
          captureIndex: 1,
          alias: 'p',
          indexName: 'relation__topic__category__topic_pkey',
          indexCondition: '(subject_id = ANY ($1))',
          filter: '(($2 IS NULL) OR (ROW(subject_id, object_id) > ROW($2, $3)))',
        }),
      ),
    ).toThrow('without a residual filter')
  })

  it('accepts single-key topics_pkey scans and rejects ROW() or residual filters on continuation', () => {
    expect(() =>
      assertTopicMergePriorityCursorSeek(
        planResult({
          scenarioId: 'topic-merge-priority-preflight-at-cap',
          captureIndex: 2,
          alias: 'p',
          indexName: 'topics_pkey',
          indexCondition: '(id = ANY ($1))',
        }),
      ),
    ).not.toThrow()
    expect(() =>
      assertTopicMergePriorityCursorSeek(
        planResult({
          scenarioId: 'topic-merge-priority-preflight-at-cap',
          captureIndex: 3,
          alias: 'p',
          indexName: 'topics_pkey',
          indexCondition: '((id = ANY ($1)) AND (id > $2))',
        }),
      ),
    ).not.toThrow()
    expect(() =>
      assertTopicMergePriorityCursorSeek(
        planResult({
          scenarioId: 'topic-merge-priority-preflight-at-cap',
          captureIndex: 3,
          alias: 'p',
          indexName: 'topics_pkey',
          indexCondition: '((id = ANY ($1)) AND (ROW(id, id) > ROW($2, $3)))',
        }),
      ),
    ).toThrow('without a ROW() comparison or residual filter')
    expect(() =>
      assertTopicMergePriorityCursorSeek(
        planResult({
          scenarioId: 'topic-merge-priority-preflight-at-cap',
          captureIndex: 3,
          alias: 'p',
          indexName: 'topics_pkey',
          indexCondition: '(id = ANY ($1))',
          filter: '(($2 IS NULL) OR (id > $2))',
        }),
      ),
    ).toThrow('without a ROW() comparison or residual filter')
  })
})
