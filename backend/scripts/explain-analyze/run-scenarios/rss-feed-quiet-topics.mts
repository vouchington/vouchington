import { beginTransaction } from '@data-stores/psql'
import { registerScenarioContract } from '../plan-expectations.mts'
import { getRssFeedItemFeedIds } from '../run-services.mts'
import { runAndCapture, seedUser } from '../run-support.mts'
import {
  seedQuietTopicFollows,
  QUIET_TOPIC_COUNT,
  QUIET_TOPIC_VIEWER_ID,
} from '../seed-data/rss-feed-sparse-follows.mts'

export async function runQuietTopicPage(): Promise<void> {
  await using transaction = await beginTransaction()
  await seedQuietTopicFollows(transaction)
  const scenarioId = 'rss-feed-item-feed-many-quiet-topics'
  registerScenarioContract(scenarioId, {
    allowEmptyResult: true, // No followed topic has a recent link, so there are no delivery keys.
    expectations: [
      { kind: 'maxProcessedRows', relation: 'topic_aliases', max: QUIET_TOPIC_COUNT },
      { kind: 'maxProcessedRows', relation: 'rss_feed_items', max: 0 },
    ],
    crossPartition: {
      rss_feed_items: 'The sparse walk must find no keys anywhere within the week.',
    },
  })
  await runAndCapture(
    scenarioId,
    async () => {
      const page = await getRssFeedItemFeedIds(
        { ...seedUser, id: QUIET_TOPIC_VIEWER_ID, username: 'seeduser19990' },
        { feed_type: 'follow_topics', limit: 25 },
        new Date(),
        { query: transaction },
      )
      if (page.results.length || page.page_info.has_next_page || page.page_info.end_cursor)
        throw new Error('Quiet topic follows must end immediately without a scan continuation')
    },
    undefined,
    undefined,
    { transaction },
  )
}
