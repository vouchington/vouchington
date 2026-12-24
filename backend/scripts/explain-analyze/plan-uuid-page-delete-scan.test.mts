import { collectPlanNodes, type ExplainResult } from '@vouchington/explain-plan'
import { describe, expect, it } from 'vitest'
import { assertBoundedIndexRead } from './plan-max-processed-rows.mts'

describe('UUID page delete scans', () => {
  const table = 'url_hacker_news_stories'
  const primary = 'url_hacker_news_stories_pkey'
  const condition = '(url_id = ANY ((InitPlan 1).col1))'
  const init = { 'Node Type': 'Result', 'Subplan Name': 'InitPlan 1' }
  const probe = {
    'Node Type': 'Bitmap Index Scan',
    'Index Name': primary,
    'Index Cond': condition,
  }
  // The plan CI got: the planner read the primary key through a bitmap.
  const heap = {
    'Node Type': 'Bitmap Heap Scan',
    'Relation Name': table,
    'Recheck Cond': condition,
    Plans: [probe],
  }
  const indexScan = {
    'Node Type': 'Index Scan',
    'Relation Name': table,
    'Index Name': primary,
    'Index Cond': condition,
  }

  function check(...children: Record<string, unknown>[]) {
    const result: ExplainResult = {
      name: 'deleteExpiredHackerNewsStories:force_custom_plan',
      query_text:
        '/* deleteExpiredHackerNewsStories */ DELETE FROM url_hacker_news_stories WHERE url_id = ANY((SELECT $1::uuid[])::uuid[])',
      plan: {
        Plan: {
          'Node Type': 'ModifyTable',
          Operation: 'Delete',
          'Relation Name': table,
          Plans: children,
        },
      },
      execution_time_ms: 1,
      planning_time_ms: 1,
      timestamp: '2026-01-01T00:00:00.000Z',
    }
    assertBoundedIndexRead(result, collectPlanNodes(result.plan), {
      kind: 'boundedIndexRead',
      relation: table,
      index: primary,
      keys: ['url_id'],
      deleteByUuidPage: 'deleteExpiredHackerNewsStories',
    })
  }

  const bitmapOf = (child: Record<string, unknown>) => ({ ...heap, Plans: [child] })

  it.each([
    ['an index scan', indexScan],
    ['a bitmap scan of the same index', heap],
  ])('accepts %s of the supplied page', (_, read) => {
    expect(() => check(init, read)).not.toThrow()
  })

  it.each([
    ['a sequential scan', { 'Node Type': 'Seq Scan', 'Relation Name': table, Filter: condition }],
    ['an index scan of another index', { ...indexScan, 'Index Name': 'another_index' }],
    ['a filtered index scan', { ...indexScan, Filter: '(points > 0)' }],
    ['a bitmap scan of another index', bitmapOf({ ...probe, 'Index Name': 'another_index' })],
    ['a wider bitmap condition', bitmapOf({ ...probe, 'Index Cond': '(url_id > $2)' })],
    ['a missing bitmap condition', bitmapOf({ ...probe, 'Index Cond': undefined })],
    ['a different recheck condition', { ...heap, 'Recheck Cond': '(url_id > $2)' }],
    ['a filtered bitmap scan', { ...heap, Filter: '(points > 0)' }],
    ['a BitmapOr', bitmapOf({ 'Node Type': 'BitmapOr', Plans: [probe, probe] })],
    ['a BitmapAnd', bitmapOf({ 'Node Type': 'BitmapAnd', Plans: [probe, probe] })],
    ['a second bitmap child', { ...heap, Plans: [probe, probe] }],
  ])('rejects %s', (_, read) => {
    expect(() => check(init, read)).toThrow(primary)
  })

  it('rejects a second read of the relation', () => {
    expect(() => check(init, heap, indexScan)).toThrow(primary)
  })

  it('rejects a page array built from table rows', () => {
    const fromRows = { ...init, Plans: [{ 'Node Type': 'Seq Scan', 'Relation Name': 'urls' }] }
    expect(() => check(fromRows, heap)).toThrow(primary)
  })
})
