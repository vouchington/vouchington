import type { QueryExecutor } from '@data-stores/psql'
import type { RssFeedDispatchCursor, RssFeedDispatchPage } from './get-to-fetch-types.mts'
import * as crawlConfig from './crawl-config.mts'
import { FAILING_DISPATCH_LANE, getRssFeedsFailing } from './get-to-fetch-failing.mts'
import { getRssFeedsHealthy } from './get-to-fetch-healthy.mts'

export { FAILING_DISPATCH_LANE } from './get-to-fetch-failing.mts'
export type {
  RssFeedDispatchCursor,
  RssFeedDispatchPage,
  RssFeedToFetch,
} from './get-to-fetch-types.mts'

type GetRssFeedsToFetchOptions = {
  limit?: number
  rawBudget?: number
  cursor?: RssFeedDispatchCursor
  asOf?: Date
  query?: QueryExecutor
}

function validateCursorTimestamp(value: string | null | undefined): void {
  if (value !== undefined && value !== null && Number.isNaN(Date.parse(value))) {
    throw new RangeError('Invalid RSS dispatch cursor timestamp')
  }
}

async function getRssFeedsTiered(
  limit: number,
  rawBudget: number,
  asOf: Date,
  cursor?: RssFeedDispatchCursor,
  query?: QueryExecutor,
): Promise<RssFeedDispatchPage> {
  const lane = cursor?.lane ?? 1
  if (!Number.isSafeInteger(lane) || lane < 1 || lane > 10)
    throw new RangeError('Invalid RSS dispatch lane')
  validateCursorTimestamp(cursor?.afterLastSucceededAt)
  validateCursorTimestamp(cursor?.afterLastFailedAt)
  if (lane === FAILING_DISPATCH_LANE) {
    return getRssFeedsFailing(limit, rawBudget, asOf, cursor, query)
  }
  return getRssFeedsHealthy(limit, rawBudget, asOf, lane, cursor, query)
}

export function getRssFeedsToFetch({
  limit,
  rawBudget,
  cursor,
  asOf = new Date(),
  query,
}: GetRssFeedsToFetchOptions = {}): Promise<RssFeedDispatchPage> {
  if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1))
    throw new RangeError('RSS feed limit must be a positive safe integer')
  const capacityBudget = crawlConfig.getCrawlCapacityBudget()
  const budget = Math.min(limit ?? capacityBudget, capacityBudget)
  const asOfMs = asOf.getTime()
  if (!Number.isFinite(asOfMs)) throw new RangeError('Invalid RSS tier scheduling time')
  const defaultRawBudget = crawlConfig.getCrawlRawReadBudget()
  const physicalBudget = Math.min(
    rawBudget ?? defaultRawBudget,
    crawlConfig.RSS_FEED_CRAWL_MAX_VALUES.raw_read_budget,
  )
  if (!Number.isSafeInteger(physicalBudget) || physicalBudget < 1)
    throw new RangeError('RSS raw budget must be a positive safe integer')
  return getRssFeedsTiered(
    Math.min(budget, physicalBudget),
    physicalBudget,
    new Date(asOfMs),
    cursor,
    query,
  )
}

export { getRssFeedByIdToFetch } from './get-by-id-to-fetch.mts'
