import { read } from '@data-stores/psql'
import { registerScenarioContract } from '../plan-expectations.mts'
import { getRssFeedItemFeedIds } from '../run-services.mts'
import { runAndCapture, seedUser } from '../run-support.mts'
import {
  RSS_FEED_SPARSE_SHARED_MATCH_COUNT,
  RSS_FEED_SPARSE_VOTED_ITEM_GUID,
  RSS_FEED_SPARSE_VIEWER_ID,
} from '../seed-data/rss-feed-sparse-follows.mts'

const sparseViewer = {
  ...seedUser,
  id: RSS_FEED_SPARSE_VIEWER_ID,
  username: 'seeduser2451',
}

const FEED_TYPES = ['follow_rss_feeds', 'follow_topics', 'any'] as const
const SCENARIO_PREFIX = 'rss-feed-item-feed-sparse-follows'
const MATCH_COUNT = RSS_FEED_SPARSE_SHARED_MATCH_COUNT + 1

function registerSparsePage(scenarioId: string): void {
  registerScenarioContract(scenarioId, {
    expectations: [
      { kind: 'custom', name: 'rssFeedPageWorkload' },
      // Seven matching items, with separate forward and reverse association probes.
      {
        kind: 'maxProcessedRows',
        relation: 'rss_feed_items',
        max: 2 * MATCH_COUNT,
      },
      {
        kind: 'maxProcessedRows',
        relation: 'rss_feed_item_sources',
        max: 8 * MATCH_COUNT,
      },
      {
        kind: 'maxProcessedRows',
        relation: 'rss_feed_item_categories',
        max: 8 * MATCH_COUNT,
      },
    ],
    crossPartition: {
      rss_feed_items: 'A sparse follow can match items anywhere within the requested week.',
    },
  })
}

export async function runRssFeedSparseFollowScenarios(): Promise<void> {
  const { rows } = await read<{ id: string }>(
    `/* readSparseVotedItemId */ SELECT id FROM rss_feed_item_guids WHERE guid = $1`,
    [RSS_FEED_SPARSE_VOTED_ITEM_GUID],
  )
  const votedItem = rows[0]
  if (!votedItem) throw new Error('Sparse follows fixture requires its voted-topic item')

  const idsByFeedType = new Map<(typeof FEED_TYPES)[number], string[]>()
  for (const feedType of FEED_TYPES) {
    const scenarioId = `${SCENARIO_PREFIX}-${feedType.replaceAll('_', '-')}`
    registerSparsePage(scenarioId)
    await runAndCapture(scenarioId, async () => {
      const page = await getRssFeedItemFeedIds(sparseViewer, { feed_type: feedType, limit: 25 })
      const ids = page.results.map(item => item.id)
      const includesVotedItem = feedType !== 'follow_rss_feeds'
      const expectedCount = includesVotedItem ? MATCH_COUNT : RSS_FEED_SPARSE_SHARED_MATCH_COUNT
      if (
        new Set(ids).size !== expectedCount ||
        ids.length !== expectedCount ||
        ids.includes(votedItem.id) !== includesVotedItem ||
        page.page_info.has_next_page
      ) {
        throw new Error(`${scenarioId} must return the distinct matches for its feed mode`)
      }
      idsByFeedType.set(feedType, ids)
    })
  }

  const allIds = idsByFeedType.get('any')
  const sourceIds = idsByFeedType.get('follow_rss_feeds')
  const topicIds = idsByFeedType.get('follow_topics')
  if (
    !allIds ||
    !sourceIds ||
    !topicIds ||
    topicIds.some((id, index) => id !== allIds[index]) ||
    allIds.filter(id => id !== votedItem.id).some((id, index) => id !== sourceIds[index])
  )
    throw new Error('Sparse feed modes must return their matched items in the same order')

  const limit = 5
  let firstIds: string[] = []
  let cursor: string | undefined
  registerSparsePage(`${SCENARIO_PREFIX}-first`)
  await runAndCapture(`${SCENARIO_PREFIX}-first`, async () => {
    const page = await getRssFeedItemFeedIds(sparseViewer, { limit })
    firstIds = page.results.map(item => item.id)
    if (firstIds.length !== limit || !page.page_info.has_next_page || !page.page_info.end_cursor)
      throw new Error('Sparse follows must fill the first page and return a continuation cursor')
    cursor = page.page_info.end_cursor
  })

  registerSparsePage(`${SCENARIO_PREFIX}-after`)
  await runAndCapture(`${SCENARIO_PREFIX}-after`, async () => {
    const page = await getRssFeedItemFeedIds(sparseViewer, { limit, after: cursor })
    const combinedIds = [...firstIds, ...page.results.map(item => item.id)]
    if (
      combinedIds.length !== allIds.length ||
      combinedIds.some((id, index) => id !== allIds[index]) ||
      page.page_info.has_next_page
    ) {
      throw new Error('Sparse follows must return the remaining items in order and end the list')
    }
  })
}
