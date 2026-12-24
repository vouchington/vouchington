import { writeCoverageCapture } from './explain-coverage-fixture.mts'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { reportCoverage } from '../explain-coverage.mts'

describe('EXPLAIN coverage artifacts', () => {
  it('rejects incomplete artifacts', async () => {
    const fixtureDir = mkdtempSync(join(tmpdir(), 'explain-coverage-partial-'))
    try {
      const resultsPath = join(fixtureDir, 'results.json')
      await writeCoverageCapture(resultsPath, {
        results: [{ name: 'lock', query_text: '/* lock */ SELECT 1', scenario_id: 'first' }],
        completedScenarioIds: ['first'],
      })
      await expect(reportCoverage([], resultsPath, ['first', 'later'])).rejects.toThrow(
        'Incomplete EXPLAIN scenario artifact',
      )
      await writeCoverageCapture(resultsPath, {
        results: [
          { name: 'lock', query_text: '/* lock */ SELECT 1', scenario_id: 'first' },
          { name: 'late', query_text: '/* late */ SELECT 1', scenario_id: 'later' },
        ],
        completedScenarioIds: ['first'],
      })
      await expect(reportCoverage([], resultsPath, ['first', 'later'])).rejects.toThrow(
        'Incomplete EXPLAIN scenario artifact',
      )
    } finally {
      rmSync(fixtureDir, { recursive: true, force: true })
    }
  })
  it.each([
    ['leading comments', '/* q */\n-- policy: exact lookup\n/* more */ SELECT id FROM topics', 1],
    ['a table command', '/* q */ TABLE topics', 1],
    ['a locking CTE', '/* q */ WITH r AS (SELECT id FROM jobs FOR UPDATE) SELECT id FROM r', 1],
    ['a parenthesized union', '/* q */ (SELECT 1) UNION ALL (SELECT 2)', 1],
    ['a column named like a verb', '/* q */ WITH r AS (SELECT "update" FROM t) SELECT 1 FROM r', 1],
    ['an update', '/* q */ -- policy\nUPDATE topics SET active = true', 0],
    ['a writing CTE', '/* q */ WITH r AS (DELETE FROM jobs RETURNING id) SELECT id FROM r', 0],
    ['a savepoint', '/* q */ SAVEPOINT page', 0],
  ])('classifies %s', async (_, sqlText, reads) => {
    const report = await reportForCall(`write(${JSON.stringify(sqlText)})`)
    expect(report).toMatchObject({ annotatedStatements: 1, reads, unclassifiedStatements: [] })
  })

  it('counts SQL with a hidden verb as a read only when read() runs it', async () => {
    const hidden = '`/* q */ ${fragment}`'
    expect(await reportForCall(`read(${hidden})`)).toMatchObject({
      reads: 1,
      uncoveredReads: [expect.objectContaining({ name: 'q' })],
      unclassifiedStatements: [],
    })
    expect(await reportForCall(`write(${hidden})`)).toMatchObject({
      reads: 0,
      uncoveredReads: [],
      unclassifiedStatements: [
        expect.objectContaining({ name: 'q', reason: 'unresolved-sql-fragment' }),
      ],
    })
  })

  it('counts a named read that a transaction runs', async () => {
    const report = await reportForCall('write(`/* listReviewSuccessionCandidates */ ${fragment}`)')
    expect(report).toMatchObject({ reads: 1, unclassifiedStatements: [] })
  })
})

async function reportForCall(call: string) {
  const fixtureDir = mkdtempSync(join(tmpdir(), 'explain-coverage-access-'))
  try {
    const resultsPath = join(fixtureDir, 'results.json')
    await writeCoverageCapture(resultsPath, {
      results: [{ name: 'other', query_text: '/* other */ SELECT 1', scenario_id: 'fixture' }],
      completedScenarioIds: ['fixture'],
    })
    const source = `import { read, write } from '@data-stores/psql'\n${call}\n`
    return await reportCoverage(
      [{ fileName: 'backend/services/things/query.mts', source }],
      resultsPath,
      ['fixture'],
    )
  } finally {
    rmSync(fixtureDir, { recursive: true, force: true })
  }
}
