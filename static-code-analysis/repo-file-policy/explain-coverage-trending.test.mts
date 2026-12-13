import { writeCoverageCapture } from './explain-coverage-fixture.mts'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { reportCoverage } from '../explain-coverage.mts'

describe('assembled EXPLAIN reads', () => {
  it('keeps topic trending and batch access reads visible', async () => {
    const fixtureDir = mkdtempSync(join(tmpdir(), 'explain-coverage-trending-'))
    try {
      const resultsPath = join(fixtureDir, 'results.json')
      await writeCoverageCapture(resultsPath, {
        results: [{ name: 'other', query_text: '/* other */ SELECT 1', scenario_id: 'fixture' }],
        completedScenarioIds: ['fixture'],
      })
      const paths = [
        'backend/services/trending-topics/get-trending-topics.mts',
        'backend/services/posts/check-privacy-access-batch.mts',
      ]
      const sources = paths.map(fileName => ({
        fileName,
        source: readFileSync(join(import.meta.dirname, '../..', fileName), 'utf8'),
      }))
      const report = await reportCoverage(sources, resultsPath, ['fixture'])
      expect(report.reads).toBe(4)
      expect(
        report.unclassifiedStatements.map(statement => [statement.name, statement.reason]),
      ).toEqual([
        ['canViewPostsBatch', 'unresolved-sql-fragment'],
        ['canViewPostsBatch', 'unresolved-sql-fragment'],
      ])
      expect(report.uncoveredReads.map(read => read.name)).toEqual(
        Array(4).fill('getTrendingTopics'),
      )
    } finally {
      rmSync(fixtureDir, { recursive: true, force: true })
    }
  })
})
