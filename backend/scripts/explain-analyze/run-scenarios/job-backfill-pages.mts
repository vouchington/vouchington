import { getMaxUuidv7ForDate } from '@modules/utils/ids'
import { readPendingCrawlEmbedPage } from '@services/crawl-embeds/backfill'
import { readEntityReconciliationPage } from '@services/entity-listener-reconciliation/candidates-query'
import {
  streamCommunitiesNeedingLanguageDetection,
  streamCrawlsNeedingLanguageDetection,
  streamPostsNeedingLanguageDetection,
  streamRssFeedItemsNeedingLanguageDetection,
  streamTopicsNeedingLanguageDetection,
  streamUsersNeedingLanguageDetection,
} from '@services/language-detection/backfill'
import {
  deleteTestPendingCrawlEmbeds,
  insertTestPendingCrawlEmbeds,
} from '@voucha/test-helpers/entities/crawl-embeds'
import { createTestUrlWithHostname } from '@voucha/test-helpers/entities/urls'
import { runAndCapture } from '../run-support.mts'
import { registerScenarioContract } from '../plan-expectations.mts'

/** The second page of each background job's keyset walk, resumed past its first rows. */
export async function runJobBackfillPageScenarios(): Promise<void> {
  await runCrawlEmbedBackfillPage()
  await runLanguageDetectionBackfillPages()
  await runEntityReconciliationPage()
}

async function runCrawlEmbedBackfillPage(): Promise<void> {
  const ids = await insertTestPendingCrawlEmbeds(await createTestUrlWithHostname(), 2_000)
  const sweepEndId = getMaxUuidv7ForDate(new Date(Date.now() + 60_000))
  registerScenarioContract('crawl-embed-backfill-page', {
    expectations: [{ kind: 'maxProcessedRows', relation: 'crawls', max: 600 }],
  })
  await runAndCapture('crawl-embed-backfill-page', async () => {
    const rows = await readPendingCrawlEmbedPage(ids[1000], sweepEndId, 500, undefined)
    if (rows.length !== 500 || rows[0]?.id !== ids[1001])
      throw new Error('Expected a full page of pending crawls after the cursor')
  })
  // Later scenarios gate plans whose statistics samples these extra crawls would outgrow.
  await deleteTestPendingCrawlEmbeds(ids)
}

async function runLanguageDetectionBackfillPages(): Promise<void> {
  const pages = [
    ['language-detection-posts-page', streamPostsNeedingLanguageDetection],
    ['language-detection-rss-feed-items-page', streamRssFeedItemsNeedingLanguageDetection],
    ['language-detection-crawls-page', streamCrawlsNeedingLanguageDetection],
    ['language-detection-communities-page', streamCommunitiesNeedingLanguageDetection],
    ['language-detection-users-page', streamUsersNeedingLanguageDetection],
    ['language-detection-topics-page', streamTopicsNeedingLanguageDetection],
  ] as const
  for (const [scenario, stream] of pages) {
    const first = await stream(undefined, undefined, 10).next()
    const afterId = first.value?.at(-1)
    if (!afterId) throw new Error('Expected a seeded row to resume after')
    // A primary-key walk reads about one page. The other three filter or sort more than that.
    const relation = scenario.slice('language-detection-'.length, -'-page'.length)
    const keyWalk = ['posts', 'communities', 'topics'].includes(relation)
    registerScenarioContract(scenario, {
      expectations: keyWalk ? [{ kind: 'maxProcessedRows', relation, max: 600 }] : [],
    })
    await runAndCapture(scenario, async () => {
      await stream(undefined, afterId).next()
    })
  }
}

async function runEntityReconciliationPage(): Promise<void> {
  const window = { start: new Date(Date.now() - 86_400_000), end: new Date(Date.now() + 60_000) }
  const earlier = await readEntityReconciliationPage(window, undefined, 5000)
  const last = earlier.at(-1)
  if (!last) throw new Error('Expected recently changed seeded entities')
  const after = {
    entityType: last.entity_type,
    entityId: last.entity_id,
    changedAtEpochUs: last.changed_at_epoch_us,
    ...(last.change_id ? { changeId: last.change_id } : {}),
  }
  registerScenarioContract('entity-reconciliation-page-resumed', { expectations: [] })
  await runAndCapture('entity-reconciliation-page-resumed', async () => {
    const rows = await readEntityReconciliationPage(window, after, 500)
    if (rows.length !== 500) throw new Error('Expected a full page after the cursor')
  })
}
