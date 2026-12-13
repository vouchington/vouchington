import { captureCommentRetentionDelete } from '@voucha/test-helpers/retention-delete-plan'
import { beforeAll, describe, expect, it } from 'vitest'
import type { ExplainResult } from '@vouchington/explain-plan'
import { hackerNewsTotalsDelete } from './hacker-news-totals-delete.mts'
import { registerScenarioContract } from './plan-expectations.mts'
import { assertRequiredQueryNames } from './plan-max-processed-rows.mts'
import { assertRequiredPlanShape } from './plan-gates.mts'
import { gatedRelationReads } from './statistics-sample-guard.mts'

const relation = 'user_roles'
const index = 'idx_user_roles__role_type_id'

function roleScan(condition: string) {
  return {
    'Node Type': 'Index Only Scan',
    'Relation Name': relation,
    'Parent Relationship': 'Outer',
    'Index Name': index,
    'Index Cond': condition,
    'Actual Rows': 2,
    'Actual Loops': 1,
  }
}

function capture(scenario: string, node: Record<string, unknown>): ExplainResult {
  return {
    name: scenario,
    scenario_id: scenario,
    query_text: scenario,
    plan: { Plan: { 'Node Type': 'Limit', 'Actual Rows': 2, 'Actual Loops': 1, Plans: [node] } },
    execution_time_ms: 1,
    planning_time_ms: 1,
    timestamp: '2026-01-01T00:00:00.000Z',
  }
}

describe('critical alert role reads', () => {
  it('requires a limited index seek for each merged role and counts both toward the cap', () => {
    const scenario = 'critical-alert-recipients-continuation'
    registerScenarioContract(scenario, {
      expectations: [
        { kind: 'maxProcessedRows', relation, max: 4 },
        {
          kind: 'boundedIndexRead',
          relation,
          index,
          keys: ['role_type_id'],
          mergedPage: { after: 'user_id', branches: 2 },
        },
      ],
    })
    const role = '(role_type_id = (InitPlan 3).col1)'
    const condition = `(${role} AND (user_id > (InitPlan 4).col1))`
    const mergedPlan = (second = roleScan(condition), branchType = 'Limit') =>
      capture(scenario, {
        'Node Type': 'Merge Append',
        Plans: [
          { 'Node Type': 'Limit', Plans: [roleScan(condition)] },
          { 'Node Type': branchType, Plans: [second] },
        ],
      })

    expect(gatedRelationReads(mergedPlan())).toEqual([])
    const missingCursor = mergedPlan(roleScan(role))
    expect(() => gatedRelationReads(missingCursor)).toThrow('limited index seeks')
    const sortedBranch = mergedPlan(roleScan(condition), 'Sort')
    expect(() => gatedRelationReads(sortedBranch)).toThrow('limited index seeks')
    const overCap = mergedPlan({ ...roleScan(condition), 'Actual Rows': 3 })
    expect(() => assertRequiredPlanShape(overCap)).toThrow('processed 5 rows from user_roles')
  })

  it('checks both membership keys on either composite index', () => {
    const scenario = 'critical-alert-insert-fresh'
    registerScenarioContract(scenario, {
      expectations: [
        { kind: 'maxProcessedRows', relation, max: 4 },
        {
          kind: 'boundedIndexRead',
          relation,
          index,
          alternateIndex: 'user_roles_pkey',
          keys: ['role_type_id', 'user_id'],
        },
      ],
    })
    const scan = roleScan('((role_type_id = (InitPlan 1).col1) AND (user_id = candidates.user_id))')
    expect(gatedRelationReads(capture(scenario, scan))).toEqual([])
    const primary = { ...scan, 'Index Name': 'user_roles_pkey' }
    expect(gatedRelationReads(capture(scenario, primary))).toEqual([])
    const partial = { ...primary, 'Index Cond': '(user_id = candidates.user_id)' }
    expect(() => gatedRelationReads(capture(scenario, partial))).toThrow('role_type_id')
  })
})

describe('retention child deletes', () => {
  const scenario = 'hacker-news-retention-deletes-at-cap'
  const table = 'url_hacker_news_comments'
  const primary = 'url_hacker_news_comments_pkey'
  const query = 'deleteExpiredHackerNewsComments'
  beforeAll(() => {
    registerScenarioContract(scenario, {
      allowEmptyResult: true,
      expectations: [
        {
          kind: 'maxProcessedRows',
          relation: 'url_hacker_news_totals',
          max: 1,
        },
        hackerNewsTotalsDelete,
        { kind: 'maxProcessedRows', relation: 'url_hacker_news_stories', max: 2 },
        {
          kind: 'boundedIndexRead',
          relation: 'url_hacker_news_stories',
          index: 'url_hacker_news_stories_pkey',
          keys: ['url_id'],
          deleteByUuidPage: 'deleteExpiredHackerNewsStories',
        },
        { kind: 'maxProcessedRows', relation: table, max: 2 },
        {
          kind: 'boundedIndexRead',
          relation: table,
          index: primary,
          keys: ['url_id'],
          deleteByUuidPage: query,
        },
      ],
    })
  })

  it('requires the selector and each exact delete name per capture and plan mode', () => {
    const comments = captureCommentRetentionDelete()
    const stories = { ...comments, query_text: '/* deleteExpiredHackerNewsStories */' }
    const totals = { ...comments, query_text: '/* deleteExpiredHackerNewsTotals */' }
    const selector = { ...comments, query_text: `/* ${hackerNewsTotalsDelete.lockedPage.name} */` }
    const renamed = { ...stories, query_text: '/* deleteExpiredHackerNewsStoriesBackup */' }
    expect(() =>
      assertRequiredQueryNames(scenario, [selector, totals, comments, renamed], ['auto']),
    ).toThrow('deleteExpiredHackerNewsStories')
    expect(() => assertRequiredQueryNames(scenario, [selector, totals, stories], ['auto'])).toThrow(
      query,
    )
    expect(() =>
      assertRequiredQueryNames(scenario, [selector, comments, stories], ['auto']),
    ).toThrow('deleteExpiredHackerNewsTotals')
    const deletes = [comments, stories, totals]
    const complete = [selector, ...deletes]
    expect(() => assertRequiredQueryNames(scenario, complete, ['auto'])).not.toThrow()
    const genericDeletes = deletes.map(result => ({
      ...result,
      plan_cache_mode: 'force_generic_plan' as const,
    }))
    expect(() =>
      assertRequiredQueryNames(
        scenario,
        [...complete, ...genericDeletes],
        ['auto', 'force_generic_plan'],
      ),
    ).toThrow(`${hackerNewsTotalsDelete.lockedPage.name} in force_generic_plan`)
  })

  it.each(['url_hacker_news_stories', table, 'url_hacker_news_totals'])(
    'rejects a separately named sibling reading %s',
    child => {
      const sibling = {
        ...capture(scenario, { 'Node Type': 'Seq Scan', 'Relation Name': child }),
        name: 'inspectExpiredReferences',
        query_text: '/* inspectExpiredReferences */',
      }
      expect(() => gatedRelationReads(sibling)).toThrow(`${child}_pkey`)
    },
  )

  it('checks the named selector against the locked cutoff before the totals delete', () => {
    const { lockedPage, relation: totals } = hackerNewsTotalsDelete
    const scan = {
      'Node Type': 'Index Scan',
      'Parent Relationship': 'Outer',
      'Relation Name': totals,
      'Index Name': lockedPage.index,
      'Index Cond': '(looked_up_at < $1)',
    }
    const locked = { 'Node Type': 'LockRows', 'Parent Relationship': 'Outer', Plans: [scan] }
    const page = {
      ...capture(scenario, locked),
      query_text: '/* selectExpiredHackerNewsReferences */',
    }
    expect(gatedRelationReads(page)).toEqual([])
    expect(() => gatedRelationReads({ ...page, query_text: '/* otherSelector */' })).toThrow(
      hackerNewsTotalsDelete.index,
    )
    expect(() =>
      gatedRelationReads({ ...capture(scenario, scan), query_text: page.query_text }),
    ).toThrow(lockedPage.index)
  })

  it('checks the locked URL array on the delete scan', () => {
    const init = { 'Node Type': 'Result', 'Subplan Name': 'InitPlan 1' }
    const scan = {
      'Node Type': 'Index Scan',
      'Relation Name': table,
      'Index Name': primary,
      'Index Cond': '(url_id = ANY ((InitPlan 1).col1))',
      'Actual Rows': 2,
      'Actual Loops': 1,
    }
    const result = captureCommentRetentionDelete(init, scan)
    expect(gatedRelationReads(result)).toEqual([])
    expect(() => assertRequiredPlanShape(result)).not.toThrow()
    expect(() =>
      gatedRelationReads(captureCommentRetentionDelete(init, { ...scan, 'Index Cond': undefined })),
    ).toThrow(primary)
    expect(() =>
      gatedRelationReads(captureCommentRetentionDelete({ ...init, Plans: [roleScan('')] }, scan)),
    ).toThrow(primary)
    expect(() => gatedRelationReads(captureCommentRetentionDelete(init, scan, scan))).toThrow(
      primary,
    )
    expect(() =>
      assertRequiredPlanShape(captureCommentRetentionDelete(init, { ...scan, 'Actual Rows': 3 })),
    ).toThrow('processed 3 rows')
    expect(gatedRelationReads(capture(scenario, { 'Node Type': 'Result' }))).toEqual([])
  })
})

describe('Hacker News totals pages', () => {
  const table = 'url_hacker_news_totals'
  const lookup = 'idx_url_hacker_news_totals__looked_up_at__url_id'
  const scan = {
    'Node Type': 'Index Scan',
    'Relation Name': table,
    'Parent Relationship': 'Outer',
    'Index Name': lookup,
    'Actual Rows': 2,
    'Actual Loops': 1,
  }
  function register(id: string, cutoffPage: 'locked' | 'continuation') {
    registerScenarioContract(id, {
      expectations: [
        { kind: 'maxProcessedRows', relation: table, max: 2 },
        {
          kind: 'boundedIndexRead',
          relation: table,
          index: lookup,
          keys: ['looked_up_at', 'url_id'],
          cutoffPage,
        },
      ],
    })
  }

  it('requires both cursor columns in the range, including on an exhausted page', () => {
    const id = 'hacker-news-readmission-mostly-fresh-exhausted'
    register(id, 'continuation')
    const condition = '((looked_up_at <= $1) AND (ROW(looked_up_at, url_id) > ROW($2, $3)))'
    const seek = { ...scan, 'Index Cond': condition, 'Actual Rows': 0 }
    expect(gatedRelationReads(capture(id, seek))).toEqual([])
    expect(() =>
      gatedRelationReads(capture(id, { ...seek, 'Index Cond': '(looked_up_at <= $1)' })),
    ).toThrow(lookup)
    expect(() => gatedRelationReads(capture(id, { ...seek, 'Index Name': 'other' }))).toThrow(
      lookup,
    )
  })

  it('allows only the lock step between the limit and an unfiltered expiry seek', () => {
    const id = 'hacker-news-retention-page'
    register(id, 'locked')
    const expiry = {
      ...scan,
      'Index Cond': "(looked_up_at < '2026-01-01'::timestamp with time zone)",
    }
    const locked = { 'Node Type': 'LockRows', 'Parent Relationship': 'Outer', Plans: [expiry] }
    expect(gatedRelationReads(capture(id, locked))).toEqual([])
    expect(() => gatedRelationReads(capture(id, { ...locked, 'Node Type': 'Sort' }))).toThrow(
      lookup,
    )
    const filtered = { ...locked, Plans: [{ ...expiry, Filter: 'url_id = ANY ($3)' }] }
    expect(() => gatedRelationReads(capture(id, filtered))).toThrow(lookup)
  })
})
