import { createPlanCapture, writePlanCaptureFile } from '@vouchington/explain-plan'
import { describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { alternativeProbe, forcedProbe } from './seq-scan-ties.mts'
import { assertNoNewSeqScans } from './seq-scan-baseline.mts'
import { loadLatestPairedResults } from './paired-results.mts'

describe('explain analyze summary helpers', () => {
  it('gates new and stale large-table scans by mode and normalized parent relation', () => {
    const result = (
      name: string,
      relation: string,
      mode: 'force_custom_plan' | 'force_generic_plan',
    ) => ({
      name,
      scenario_id: 'hydration',
      capture_index: 0,
      plan_cache_mode: mode,
      // ast-grep-ignore: no-sql-in-backend-tests -- synthetic ExplainResult fixture for analyze unit test
      query_text: 'SELECT 1',
      plan: {
        Plan: {
          'Node Type': 'Seq Scan',
          'Relation Name': relation,
          'Actual Rows': 1,
          'Actual Loops': 1,
        },
      },
      execution_time_ms: 1,
      planning_time_ms: 1,
      timestamp: new Date().toISOString(),
    })
    const results = [
      result('monthly', 'crawls__p_2026_10', 'force_custom_plan'),
      result('default', 'posts__default', 'force_generic_plan'),
    ]
    const baseline = {
      'hydration|0|monthly|force_custom_plan': ['crawls'],
      'hydration|0|default|force_generic_plan': ['posts'],
    }
    expect(assertNoNewSeqScans(results, results, baseline)).toEqual({
      onlyFirst: [],
      onlyRepeated: [],
    })
    const partialBaseline = { ...baseline, 'other|0|old|force_custom_plan': ['topics'] }
    expect(assertNoNewSeqScans(results, results, partialBaseline, ['hydration'])).toEqual({
      onlyFirst: [],
      onlyRepeated: [],
    })
    const renamed = [
      { ...results[0], name: 'renamed', plan: { Plan: { 'Node Type': 'Result' } } },
      results[1],
    ]
    expect(() => assertNoNewSeqScans(renamed, renamed, partialBaseline, ['hydration'])).toThrow(
      'stale [hydration|0|monthly|force_custom_plan:crawls]',
    )
    const noScan = {
      ...results[0],
      plan: { Plan: { 'Node Type': 'Result', 'Actual Rows': 1 } },
    }
    expect(() => assertNoNewSeqScans([noScan], [noScan], baseline, ['hydration'])).toThrow(
      'stale [hydration|0|monthly|force_custom_plan:crawls]',
    )
    const withoutDefault = [
      results[0],
      { ...results[1], plan: { Plan: { 'Node Type': 'Result', 'Actual Rows': 1 } } },
    ]
    expect(
      assertNoNewSeqScans(results, withoutDefault, {
        'hydration|0|monthly|force_custom_plan': ['crawls'],
      }),
    ).toEqual({
      onlyFirst: ['hydration|0|default|force_generic_plan:posts'],
      onlyRepeated: [],
    })
    expect(
      assertNoNewSeqScans(withoutDefault, results, {
        'hydration|0|monthly|force_custom_plan': ['crawls'],
      }),
    ).toEqual({
      onlyFirst: [],
      onlyRepeated: ['hydration|0|default|force_generic_plan:posts'],
    })
    expect(assertNoNewSeqScans(results, withoutDefault, baseline)).toEqual({
      onlyFirst: ['hydration|0|default|force_generic_plan:posts'],
      onlyRepeated: [],
    })
    expect(assertNoNewSeqScans(withoutDefault, results, baseline)).toEqual({
      onlyFirst: [],
      onlyRepeated: ['hydration|0|default|force_generic_plan:posts'],
    })
    expect(assertNoNewSeqScans([results[0]], [results[0]], baseline)).toEqual({
      onlyFirst: [],
      onlyRepeated: [],
    })
    const autoResults = [{ ...results[0], plan_cache_mode: 'auto' as const }]
    expect(assertNoNewSeqScans(autoResults, autoResults, baseline)).toEqual({
      onlyFirst: [],
      onlyRepeated: [],
    })
    const newCustomScan = [result('monthly', 'posts', 'force_custom_plan')]
    expect(() => assertNoNewSeqScans(newCustomScan, newCustomScan, baseline)).toThrow(
      'new [hydration|0|monthly|force_custom_plan:posts]',
    )
    expect(() =>
      assertNoNewSeqScans(results, results, {
        ...baseline,
        'other|0|old|force_custom_plan': ['topics'],
      }),
    ).toThrow('stale [other|0|old|force_custom_plan:topics]')
    expect(() =>
      assertNoNewSeqScans(results, results, {
        ...baseline,
        'other|0|empty|force_generic_plan': [],
      }),
    ).toThrow('stale [other|0|empty|force_generic_plan]')
    expect(() =>
      assertNoNewSeqScans(results, results, {
        'hydration|0|monthly|force_custom_plan': ['crawls'],
      }),
    ).toThrow('new [hydration|0|default|force_generic_plan:posts]')
    expect(() => assertNoNewSeqScans(results, [results[0]], baseline)).toThrow(
      'changed its query identities',
    )
    expect(() =>
      assertNoNewSeqScans(
        results,
        // ast-grep-ignore: no-sql-in-backend-tests -- synthetic ExplainResult fixture for analyze unit test
        [results[0], { ...results[1], query_text: 'SELECT 2' }],
        baseline,
      ),
    ).toThrow('changed its query identities')
  })

  it('requires exactly two passes sharing one manifest', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'explain-pair-'))
    const path = join(directory, 'capture-2026.json')
    try {
      const single = createPlanCapture({ passes: [[]], completedScenarioIds: ['a'] })
      await writePlanCaptureFile(path, single)
      await expect(loadLatestPairedResults(directory)).rejects.toThrow(
        'Expected two EXPLAIN passes',
      )
      const result = {
        name: 'a',
        scenario_id: 'a',
        query_text: 'fixture',
        timestamp: '2026-01-01T00:00:00Z',
        execution_time_ms: 1,
        planning_time_ms: 1,
        plan: {},
        probes: {
          no_seq_scan: alternativeProbe(
            { settings: { enable_seqscan: 'off' }, total_cost: 12 },
            false,
          ),
          force_seq_scan: forcedProbe(
            { settings: { enable_indexscan: 'off' }, total_cost: 27 },
            { posts: 15 },
          ),
        },
      }
      const paired = createPlanCapture({
        passes: [[result], [{ ...result, execution_time_ms: 2 }]],
        completedScenarioIds: ['a'],
      })
      await writePlanCaptureFile(path, paired)
      expect((await loadLatestPairedResults(directory)).capture).toEqual(paired)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })
})
