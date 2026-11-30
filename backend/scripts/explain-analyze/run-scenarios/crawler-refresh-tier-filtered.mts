import assert from 'node:assert/strict'
import onError from '@modules/on-error'
import { write } from '@data-stores/psql'
import {
  refreshHostnameCrawler,
  searchCrawlerRefreshUrlCandidatesByHostnameId,
} from '@services/crawlers/refresh'
import { createTestUser } from '@voucha/test-helpers/entities/users'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import { seedUuid } from '../seed-data/common.mts'

/** Verify healthy refresh caps raw reads when many non-due Tier 1 rows sort ahead of a due URL. */
export async function runCrawlerRefreshTierFilteredScenario(hostnameId: string): Promise<void> {
  const actor = await createTestUser()
  const leadNonDueTier1Ids = Array.from({ length: 20 }, (_, index) => seedUuid(1000 + index, '9e'))
  const trailingNonDueTier1Ids = Array.from({ length: 180 }, (_, index) =>
    seedUuid(1020 + index, '9e'),
  )
  const duePlainUrlId = seedUuid(1500, '9e')
  let runError: Error | undefined
  let cleanupError: Error | undefined
  try {
    await write(
      `/* seedExplainCrawlerRefreshTierLinks */ INSERT INTO user_profile_links (user_id, link_type, url_id)
       SELECT $1::uuid, 'url', url_id FROM unnest($2::uuid[]) AS url_id`,
      [actor.id, [...leadNonDueTier1Ids, ...trailingNonDueTier1Ids]],
    )
    await write(
      `/* seedExplainCrawlerRefreshTierStates */ UPDATE url_crawl_states
       SET last_fetch_failed_at = NULL,
         last_fetch_succeeded_at = CASE
           WHEN url_id = ANY($2::uuid[]) THEN CURRENT_TIMESTAMP - INTERVAL '5 days'
           WHEN url_id = $3::uuid THEN CURRENT_TIMESTAMP - INTERVAL '4 days'
           WHEN url_id = ANY($4::uuid[]) THEN CURRENT_TIMESTAMP - INTERVAL '3 days'
           ELSE CURRENT_TIMESTAMP - INTERVAL '1 minute'
         END
       WHERE hostname_id = $1::uuid`,
      [hostnameId, leadNonDueTier1Ids, duePlainUrlId, trailingNonDueTier1Ids],
    )
    await write(
      `/* seedExplainCrawlerRefreshTierAnalyze */ VACUUM (ANALYZE, INDEX_CLEANUP ON) urls, url_crawl_states, user_profile_links`,
    )
    registerScenarioContract('crawler-refresh-tier-filtered', {
      expectations: [
        { kind: 'usesIndexes', indexes: ['idx_url_crawl_states__hostname_healthy'], noSort: true },
        { kind: 'maxProcessedRows', relation: 'url_crawl_states', max: 15 },
        { kind: 'maxProcessedRows', relation: 'urls', max: 1 },
      ],
      seededRows: { urls: 25_100, url_crawl_states: 25_100, crawls: 20_470 },
    })
    await runAndCapture(
      'crawler-refresh-tier-filtered',
      async () => {
        const first = await refreshHostnameCrawler(hostnameId)
        assert.ok(first.nextCursor)
        assert.deepEqual(first.nextCursor.selectedUrlIds, [])

        const second = await refreshHostnameCrawler(hostnameId, first.nextCursor)
        assert.ok(second.nextCursor)
        assert.deepEqual(second.nextCursor.selectedUrlIds, [duePlainUrlId])

        const retry = await searchCrawlerRefreshUrlCandidatesByHostnameId(hostnameId, 3)
        assert.deepEqual(
          retry.map(candidate => candidate.id),
          [duePlainUrlId],
        )
      },
      undefined,
      'searchCrawlerRefreshUrlCandidatesByHostnameId',
    )
  } catch (err) {
    runError = err instanceof Error ? err : new Error(String(err))
  } finally {
    try {
      await write(
        `/* cleanupExplainCrawlerRefreshTierLinks */ DELETE FROM user_profile_links WHERE user_id = $1::uuid`,
        [actor.id],
      )
      await write(
        `/* cleanupExplainCrawlerRefreshTierActor */ DELETE FROM users WHERE id = $1::uuid`,
        [actor.id],
      )
    } catch (err) {
      cleanupError = err instanceof Error ? err : new Error(String(err))
    }
  }
  if (runError !== undefined) {
    if (cleanupError !== undefined) onError(cleanupError)
    throw runError
  }
  if (cleanupError !== undefined) throw cleanupError
}
