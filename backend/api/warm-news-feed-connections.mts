import { performance } from 'node:perf_hooks'
import { v7 as uuidv7 } from 'uuid'
import onError from '@modules/on-error'
import { readPool, writePool, type PoolClient } from '@data-stores/psql'
import { searchCommunities } from '@services/communities'
import { getRssFeedItemFeedIds } from '@services/feeds'
import { getPostIdsByUrlIds } from '@services/posts/search/get-posts-by-url-ids'
import { getRssFeedItemsByIdBatch } from '@services/rss-feed-items/get-batch'
import { getRssFeedItemEmbedsByItems } from '@services/rss-feed-items/get-rss-feed-item-embeds'
import {
  getFeedStoryExpansions,
  getStoriesByIdBatch,
  getStoryPreviews,
  getVisiblePostStoryIdsByStoryIds,
} from '@services/stories'
import { storyRelatedItemsConfig } from '@services/stories/story-related-items-config'
import { getPrivateUserByAny } from '@services/users/get'
import type { PrivateUser } from '@services/users/types'
import { logger } from '@ts-shared/utils/logger'
import {
  parseHashtagFeedSearchOptions,
  rssFeedItemFeedParser,
} from './v1/feeds/index-routes/shared.mts'

// The API listens only after this returns. The load balancer has no health check grace period and
// gives up on a target after three failed checks 30 seconds apart, so the warm-up stays well short.
const WARM_UP_BUDGET_MS = 30_000

type Statement = (client: PoolClient) => Promise<unknown>

type WarmUpOptions = {
  read?: { pool: typeof readPool; connections: number }
  write?: { pool: typeof writePool; connections: number }
  budgetMs?: number
}

/**
 * Runs the news feed's slowest statements once on each connection that a pool keeps
 * open, so that the first reader does not wait for them. A new connection has neither a plan for a
 * prepared statement nor a loaded catalog. The statements come from the services themselves,
 * with ids that match nothing: a prepared statement is reused only for identical SQL text.
 *
 * Never rejects: errors are reported, and work still running at the budget is abandoned.
 */
export async function warmNewsFeedConnections({
  read = { pool: readPool, connections: readPool.options.min ?? 0 },
  write = { pool: writePool, connections: writePool.options.min ?? 0 },
  budgetMs = WARM_UP_BUDGET_MS,
}: WarmUpOptions = {}): Promise<void> {
  const startedAt = performance.now()
  // A checked-out client stays held until the end, so each checkout is a different connection.
  const held = new Set<PoolClient>()
  let running: PoolClient | undefined
  let expired = false
  let warmed = 0

  const release = (client: PoolClient, destroy = false) => {
    if (!held.delete(client)) return
    client.off('error', onError)
    client.release(destroy)
  }

  async function warmPool(
    { pool, connections }: { pool: typeof readPool; connections: number },
    statements: Statement[],
  ) {
    for (let index = 0; index < connections; index++) {
      if (expired) return
      // oxlint-disable-next-line no-await-in-loop -- connects one at a time, to spare the database
      const client = await pool.connect()
      held.add(client)
      client.on('error', onError)
      if (expired) return release(client)
      running = client
      // One statement at a time, so that the database stays usable for the task being replaced.
      for (const statement of statements) {
        if (expired) return
        // oxlint-disable-next-line no-await-in-loop -- one statement at a time on this connection
        await statement(client).catch(onError)
      }
      running = undefined
      warmed++
    }
  }

  async function warm() {
    // ast-grep-ignore: no-three-sequential-awaits -- both pools run the built statements, and warm one after the other so the warm-up sends the small database one statement at a time
    const { readStatements, writeStatements } = await buildStatements()
    await warmPool(read, readStatements).catch(onError)
    await warmPool(write, writeStatements).catch(onError)
  }

  let timer: NodeJS.Timeout | undefined
  const budget = new Promise<void>(resolve => {
    timer = setTimeout(() => {
      expired = true
      // Ending the connection also ends a statement that has stopped answering.
      if (running) release(running, true)
      resolve()
    }, budgetMs)
  })
  try {
    await Promise.race([warm().catch(onError), budget])
  } finally {
    clearTimeout(timer)
    for (const client of held) release(client)
  }
  logger.info('Warmed database connections', {
    event: 'news_feed_connections_warmed',
    connections: warmed,
    duration_ms: Math.round(performance.now() - startedAt),
    timed_out: expired,
  })
}

async function buildStatements(): Promise<{
  readStatements: Statement[]
  writeStatements: Statement[]
}> {
  // Story expansion writes its configured limits into the SQL text, so they must be loaded first.
  // Other configured limits in these statements are bound parameters, which leave the text alone.
  await storyRelatedItemsConfig.waitForInitialization()

  const viewer = { id: uuidv7(), roles: [] } as unknown as PrivateUser
  const itemId = uuidv7()
  const storyId = uuidv7()
  const storyResults = [
    { id: itemId, entity_id: itemId, story_id: storyId, delivery_type: 'direct' as const },
  ]
  // What the web news page sends, through the route's own parsers: a compact page, and a shorter
  // one for inline reading (web/lib/reader-page-size.ts).
  const hashtagOptions = await parseHashtagFeedSearchOptions({})
  const feedOptionsFor = (limit: '25' | '10') => ({
    ...rssFeedItemFeedParser.parse({ media_type: 'article', limit }),
    ...hashtagOptions,
    feed_type: 'any' as const,
  })
  const feedOptions = feedOptionsFor('25')

  const itemsById: Statement = client => getRssFeedItemsByIdBatch([itemId], { client })
  return {
    readStatements: [
      client => getRssFeedItemFeedIds(viewer, feedOptions, new Date(), { client }),
      client => getStoriesByIdBatch([storyId], { client }),
      client => getStoryPreviews(viewer, storyResults, { client }),
      client => getFeedStoryExpansions(viewer, storyResults, feedOptions, { client }),
      // Its story window puts the page size into the SQL text, so each size is its own statement.
      client => getFeedStoryExpansions(viewer, storyResults, feedOptionsFor('10'), { client }),
      client => getVisiblePostStoryIdsByStoryIds(viewer, [storyId], { client }),
      // A signed-out reader's eligibility filter is different SQL, so it has its own plan.
      client => getVisiblePostStoryIdsByStoryIds(null, [storyId], { client }),
      client => getPostIdsByUrlIds(viewer, [uuidv7()], { client }),
      client => getRssFeedItemEmbedsByItems([{ id: itemId, url: { id: uuidv7() } }], { client }),
      itemsById,
    ],
    // These run on the primary: the signed-in user of every request, the feed's item cache fill,
    // the signed-in reader's community list beside the feed and the signed-out embed cache fill.
    writeStatements: [
      client => getPrivateUserByAny(viewer.id, { readOnly: false, client }),
      itemsById,
      client => getRssFeedItemEmbedsByItems([{ id: itemId, url: { id: uuidv7() } }], { client }),
      client =>
        searchCommunities({
          currentUser: viewer,
          publicOnly: false,
          sort: 'name',
          limit: 3,
          client,
        }),
    ],
  }
}
