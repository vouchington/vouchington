import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  executeCapturedStatement,
  markExplainFixtureTransaction,
  readExplainFixtureMarkers,
  readExplainFixtureTransactionStatus,
} from '@voucha/test-helpers/query-capture'
import { withRollbackFixture } from './run-scenarios/rollback-fixture.mts'
import { getResults, runAndCapture } from './run-support.mts'
import { assertScenarioManifest } from './scenario-manifest-check.mts'
import { EXPLAIN_SCENARIO_MANIFEST } from './scenario-manifest.mts'

function recordedScenarioError(run: () => Promise<void>): Promise<void> {
  const seen: unknown[] = []
  const errorLog = vi.spyOn(console, 'error').mockImplementation(value => {
    seen.push(value)
  })
  return run().finally(() => {
    errorLog.mockRestore()
    const failure = seen.find(value => value instanceof Error)
    if (failure instanceof Error) throw failure
  })
}

describe('writeResults', () => {
  it('persists a captured plan when the scenario produces no witness rows', async () => {
    vi.resetModules()
    vi.stubEnv('EXPLAIN_PLAN_CACHE_MODE', 'auto')
    const captured = await import('@voucha/test-helpers/query-capture')
    const failures = await import('./scenario-failures.mts')
    const support = await import('./run-support.mts')
    await support.runAndCapture('post-search-new', async () => {
      await captured.executeCapturedStatement('/* postSearch */ SELECT 1 WHERE false')
    })
    const failing = support.getResults().at(-1)
    expect(failing?.query_text).toBe('/* postSearch */ SELECT 1 WHERE false')
    let recorded: unknown
    expect(() => {
      try {
        failures.assertNoScenarioFailures()
      } catch (err) {
        recorded = err
        throw err
      }
    }).toThrow('1 EXPLAIN scenario failure(s) [post-search-new] and 0 run check failure(s)')
    expect(() => {
      throw (recorded as AggregateError).errors[0]
    }).toThrow('postSearch (post-search-new) produced no analyzable plan with real rows')
    const outputDir = mkdtempSync(join(tmpdir(), 'explain-results-'))
    try {
      support.prepareOutputDir(outputDir)
      support.writeResults(outputDir)
      const files = readdirSync(outputDir)
      expect(files).toHaveLength(2)
      const resultFile = files.find(name => name.startsWith('results-'))
      if (!resultFile) throw new Error('writeResults did not create a new result file')
      const repeatFile = resultFile.replace(/^results-/, 'repeat-')
      const written = JSON.parse(readFileSync(join(outputDir, resultFile), 'utf8'))
      expect(written).toMatchObject({ results: [failing], completedScenarioIds: [] })
      const repeated = JSON.parse(readFileSync(join(outputDir, repeatFile), 'utf8'))
      expect(repeated).toMatchObject({ results: [], completedScenarioIds: [] })
    } finally {
      rmSync(outputDir, { recursive: true, force: true })
    }
  })
})

describe('EXPLAIN scenario manifest', () => {
  it('rejects incomplete scenario manifests', () => {
    expect(() => assertScenarioManifest(['first', 'replacement'], ['first', 'second'])).toThrow(
      'missing=[second] unexpected=[replacement]',
    )
    expect(() => assertScenarioManifest(['first', 'first'], ['first'])).toThrow(
      'duplicates=[first]',
    )
    expect(() =>
      assertScenarioManifest(EXPLAIN_SCENARIO_MANIFEST, EXPLAIN_SCENARIO_MANIFEST),
    ).not.toThrow()
  })
})

describe('EXPLAIN query capture', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('shares the fixture transaction with pooled queries and rolls it back on failure', async () => {
    const failure = new Error('failed selector')
    let xid: string
    await expect(
      withRollbackFixture(async query => {
        xid = await markExplainFixtureTransaction(query)
        expect(await readExplainFixtureMarkers()).toEqual(['visible', 'visible'])
        throw failure
      }),
    ).rejects.toBe(failure)
    expect(await readExplainFixtureTransactionStatus(xid!)).toBe('aborted')
    expect(await readExplainFixtureMarkers()).toEqual([null, null])
  })

  it('rejects scenarios that capture no SQL', async () => {
    await expect(
      recordedScenarioError(() => runAndCapture('post-search-new', async () => {})),
    ).rejects.toThrow('post-search-new captured no queries')
  })

  it('rejects an unknown plan cache mode before explaining', async () => {
    vi.stubEnv('EXPLAIN_PLAN_CACHE_MODE', 'invalid')
    await expect(
      recordedScenarioError(() =>
        runAndCapture('post-search-new', async () => {
          await executeCapturedStatement('/* postSearch */ SELECT 1')
        }),
      ),
    ).rejects.toThrow('Invalid EXPLAIN_PLAN_CACHE_MODE: "invalid"')
  })

  it('accepts captured SELECT 1 and explains it in auto mode', async () => {
    vi.stubEnv('EXPLAIN_PLAN_CACHE_MODE', 'auto')
    const before = getResults().length
    await runAndCapture('post-search-new', async () => {
      await executeCapturedStatement('/* postSearch */ SELECT 1')
    })
    const explained = getResults().slice(before)
    expect(explained.map(result => result.query_text)).toEqual(['/* postSearch */ SELECT 1'])
    expect(explained.map(result => result.plan_cache_mode)).toEqual(['auto'])
  })

  it('captures forced custom and generic plans by default', async () => {
    vi.stubEnv('EXPLAIN_PLAN_CACHE_MODE', undefined)
    const before = getResults().length
    await runAndCapture('post-search-new', async () => {
      await executeCapturedStatement('/* postSearch */ SELECT 1')
    })
    const explained = getResults().slice(before)
    expect(explained.map(result => result.query_text)).toEqual([
      '/* postSearch */ SELECT 1',
      '/* postSearch */ SELECT 1',
    ])
    expect(explained.map(result => result.plan_cache_mode)).toEqual([
      'force_custom_plan',
      'force_generic_plan',
    ])
  })
})
