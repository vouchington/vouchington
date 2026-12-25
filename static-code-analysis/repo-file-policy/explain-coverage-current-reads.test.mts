import { writeCoverageCapture } from './explain-coverage-fixture.mts'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { NAMED_READS, reportCoverage } from '../explain-coverage.mts'

describe('current EXPLAIN read inventory', () => {
  it('counts every named read, so a renamed query cannot leave a stale name', async () => {
    const fixtureDir = mkdtempSync(join(tmpdir(), 'explain-named-reads-'))
    try {
      const resultsPath = join(fixtureDir, 'results.json')
      await writeCoverageCapture(resultsPath, {
        results: [{ name: 'other', query_text: '/* other */ SELECT 1', scenario_id: 'fixture' }],
        completedScenarioIds: ['fixture'],
      })
      const sources = [
        'backend/services/copyright-notices/read-models-staff-territorial-claimants.mts',
        'backend/services/copyright-notices/retention-case-purge-parties.mts',
        'backend/services/media-delivery-safety/delivery-registry-staging-page.mts',
        'backend/services/notifications/reconcile-rss-feed-item-snapshot.mts',
        'backend/services/posts/anonymous-snapshot-query.mts',
        'backend/services/posts/review-successions/candidates.mts',
      ].map(fileName => ({
        fileName,
        source: readFileSync(join(import.meta.dirname, '../..', fileName), 'utf8'),
      }))
      const report = await reportCoverage(sources, resultsPath, ['fixture'])
      const names = new Set(report.uncoveredReads.map(read => read.name))
      expect([...NAMED_READS].filter(name => !names.has(name))).toEqual([])
    } finally {
      rmSync(fixtureDir, { recursive: true, force: true })
    }
  })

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
        'getPostRecoverySourceUrlIds',
        'getPostRelatedUrlIds',
        'getUrlHostnameCrawlerDetailsById',
      ]) {
        expect(names.filter(candidate => candidate === name)).toHaveLength(1)
      }
      for (const name of ['getHostnameCleanupPage', 'getPrivateUserByAny'])
        expect(names.filter(candidate => candidate === name)).toHaveLength(2)
      // One read for each filter list: post ids, slugs, or both.
      expect(names.filter(candidate => candidate === 'getPostCacheKeys')).toHaveLength(3)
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
