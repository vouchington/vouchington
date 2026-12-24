import { writeCoverageCapture } from './explain-coverage-fixture.mts'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { reportCoverage } from '../explain-coverage.mts'

describe('current EXPLAIN read inventory', () => {
  it('counts conditional executor reads and keeps opaque builders unclassified', async () => {
    const fixtureDir = mkdtempSync(join(tmpdir(), 'explain-current-reads-'))
    try {
      const resultsPath = join(fixtureDir, 'results.json')
      await writeCoverageCapture(resultsPath, {
        results: [{ name: 'other', query_text: '/* other */ SELECT 1', scenario_id: 'fixture' }],
        completedScenarioIds: ['fixture'],
      })
      const paths = [
        'backend/services/topics/get-batch.mts',
        'backend/services/urls-hostnames/get-batch.mts',
        'backend/services/users/get-public-batch.mts',
        'backend/services/crawls/get-html-by-url-ids.mts',
        'backend/services/embeddings-batch/orchestrator/result-source.mts',
        'backend/services/users/get.mts',
        'backend/services/stories/get-post-stories.mts',
        'backend/services/urls/get.mts',
        'backend/services/entity-cache/keys.mts',
        'backend/services/entity-relations/query.mts',
        'backend/services/hostname-blocking/relation-cleanup-pages.mts',
        'backend/services/posts/create/source-url-relation.mts',
        'backend/services/urls-hostnames/get.mts',
      ]
      const sources = paths.map(fileName => ({
        fileName,
        source: readFileSync(join(import.meta.dirname, '../..', fileName), 'utf8'),
      }))
      const report = await reportCoverage(sources, resultsPath, ['fixture'])
      const names = report.uncoveredReads.map(read => read.name)
      for (const name of [
        'getHtmlBySelectedCrawls',
        'getBatchResultSource',
        'getPostStoryIdsByStoryIds',
        'getPostStoryByPostId',
        'getUrlById',
        'getPostCacheKeys',
        'getPostRecoverySourceUrlIds',
        'getPostRelatedUrlIds',
        'getUrlHostnameCrawlerDetailsById',
      ]) {
        expect(names.filter(candidate => candidate === name)).toHaveLength(1)
      }
      for (const name of ['getHostnameCleanupPage', 'getPrivateUserByAny'])
        expect(names.filter(candidate => candidate === name)).toHaveLength(2)
      for (const name of ['getTopicsByAnyBatch', 'getUrlHostnamesByAnyBatch', 'getPublicUserByAny'])
        expect(names).toContain(name)
      expect(report.unclassifiedStatements).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            fileName: 'backend/services/entity-relations/query.mts',
            reason: 'unresolved-sql-fragment',
          }),
        ]),
      )
      expect(names).not.toContain('getPublicUsersByAnyBatch')
      expect(report.annotatedStatements).toBeGreaterThan(report.reads)
    } finally {
      rmSync(fixtureDir, { recursive: true, force: true })
    }
  })
})
