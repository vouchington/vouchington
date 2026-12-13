import { beginTransaction } from '@data-stores/psql'
import { heavyFollowUser, runAndCapture, seedUser } from '../run-support.mts'
import { getRssFeedItemFeedIds } from '../run-services.mts'
import { withSeedAnchorClock } from '../seed-clock.mts'
import { seedUuidAtTimestamp } from '../seed-data/common.mts'
import { registerRssFeedPageScenario } from './rss-feed-pages.mts'

const options = { feed_type: 'any', time_range: '1w', limit: 25 } as const
const scenario = 'rss-feed-item-feed-share-backlog'

export async function runRssShareBacklog(): Promise<void> {
  // Use the visible direct keys so unrelated seeds can change their publication times.
  const { results: direct } = await withSeedAnchorClock(() =>
    getRssFeedItemFeedIds(heavyFollowUser, options),
  )
  if (direct.length !== options.limit || direct.some(row => row.delivery_type !== 'direct'))
    throw new Error('Expected a full direct RSS page before adding shares')

  // Deliver the oldest target just ahead of each direct key, then once per second
  // behind the two pages. Even a single full share walk exceeds the inspection cap.
  const target = direct.at(-1)!
  const shares = Array.from({ length: 20_000 }, (_, index) => {
    const item = direct[index]
    const time = item
      ? item.published_at.getTime() + 1
      : target.published_at.getTime() - (index - options.limit + 1) * 1000
    return { id: seedUuidAtTimestamp(time, index), time }
  })
  const expected = [
    ...direct.map(row => ({ id: row.id, time: row.published_at.getTime() })),
    ...shares.slice(0, options.limit),
  ].toSorted((a, b) => b.time - a.time || b.id.localeCompare(a.id))

  await using transaction = await beginTransaction()
  await transaction(
    `/* seedRssShareBacklog */
     INSERT INTO rss_feed_item_feed_shares
       (recipient_user_id, id, shared_by_id, rss_feed_item_id, sort_at)
     SELECT $1, delivery.id, $2, $3, delivery.sort_at
     FROM unnest($4::uuid[], $5::timestamptz[]) AS delivery(id, sort_at)`,
    [
      heavyFollowUser.id,
      seedUser.id,
      target.entity_id,
      shares.map(row => row.id),
      shares.map(row => new Date(row.time)),
    ],
  )
  await transaction('/* analyzeRssShareBacklog */ ANALYZE rss_feed_item_feed_shares')

  async function capturePage(id: string, offset: number, after?: string) {
    let cursor: string | undefined
    registerRssFeedPageScenario(id, false, { rss_feed_item_feed_shares: shares.length })
    await runAndCapture(
      id,
      async () => {
        const page = await getRssFeedItemFeedIds(
          heavyFollowUser,
          { ...options, after },
          new Date(),
          { query: transaction },
        )
        if (
          page.results.length !== options.limit ||
          !page.results.some(row => row.delivery_type === 'share') ||
          !page.results.some(row => row.delivery_type === 'direct') ||
          page.results.some((row, index) => row.id !== expected[offset + index]?.id)
        )
          throw new Error(`${id} must preserve mixed RSS delivery order`)
        if (!page.page_info.has_next_page || !page.page_info.end_cursor)
          throw new Error(`${id} must have a continuation`)
        cursor = page.page_info.end_cursor
      },
      'share-backlog',
      undefined,
      { transaction },
    )
    return cursor
  }
  const after = await capturePage(scenario, 0)
  if (after) await capturePage(`${scenario}-after`, options.limit, after)
}
