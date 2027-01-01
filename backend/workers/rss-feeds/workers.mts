import { processPagedDispatcher } from '@data-stores/valkey-glide-mq/paged-dispatcher'
import { background } from '@queues/background/queues'
import { createBackgroundEnqueue } from '@queues/background/enqueues'
import { backgroundHandler } from '@queues/background/enqueues/define-handler'
import {
  RSS_FEEDS_DISPATCH_JOB,
  RSS_FEEDS_FETCH_JOB,
  RSS_FEEDS_WEBSUB_DISPATCH_JOB,
  RSS_FEEDS_WEBSUB_PING_JOB,
  RSS_FEEDS_WEBSUB_REQUEST_JOB,
} from '@queues/background/enqueues/rss-feeds-jobs'
import { RSS_FEEDS_ORDERING } from '@queues/rss-feeds/config'
import {
  FAILING_DISPATCH_LANE,
  getCrawlCapacityBudget,
  getCrawlPageRawReadMultiplier,
  getCrawlRawReadBudget,
  RSS_FEED_CRAWL_MAX_VALUES,
} from '@services/rss-feeds'
import { wrapHttpForRetry } from '@modules/queue-errors'
import { pingHubForFeed } from '@services/rss-xml/websub/ping-hub'
import { requestWebsubSubscription } from '@services/rss-feeds/websub/request-subscription'
import {
  processFetchRssFeed,
  processRssFeedsDispatcher,
  processWebsubDispatcher,
} from './processors.mts'

const enqueueRssContinuation = createBackgroundEnqueue(RSS_FEEDS_DISPATCH_JOB)

export const rssFeedsHandlers = [
  backgroundHandler(RSS_FEEDS_DISPATCH_JOB, async job => {
    const remainingBudget = job.data.remainingBudget ?? getCrawlCapacityBudget()
    if (!Number.isSafeInteger(remainingBudget) || remainingBudget < 0) {
      throw new TypeError('RSS dispatcher remaining budget must be a nonnegative safe integer')
    }
    const remainingRawBudget = job.data.remainingRawBudget ?? getCrawlRawReadBudget()
    if (!Number.isSafeInteger(remainingRawBudget) || remainingRawBudget < 0) {
      throw new TypeError('RSS dispatcher remaining raw budget must be a nonnegative safe integer')
    }
    const asOf = job.data.asOf ?? new Date().toISOString()
    const asOfDate = new Date(asOf)
    if (Number.isNaN(asOfDate.valueOf())) {
      throw new TypeError('RSS dispatcher asOf must be a valid timestamp')
    }
    if (
      job.data.remainingBudget === undefined ||
      job.data.remainingRawBudget === undefined ||
      job.data.asOf === undefined
    ) {
      await job.updateData({ ...job.data, remainingBudget, remainingRawBudget, asOf })
    }
    if (remainingBudget === 0 || remainingRawBudget === 0) return { count: 0, rawRowsRead: 0 }
    const lane = job.data.cursor?.lane ?? 1
    return processPagedDispatcher(job, {
      dispatcher: 'rss',
      cursorKey:
        lane === FAILING_DISPATCH_LANE ? 'lastFetchFailedAt,id' : 'lastFetchSucceededAt,id',
      target: background,
      targetName: 'background',
      readAndDispatch: async pageSize => {
        const limit = Math.min(pageSize, remainingBudget, getCrawlCapacityBudget())
        const pageRawBudget = Math.min(
          Math.max(pageSize * getCrawlPageRawReadMultiplier(), limit + 1),
          remainingRawBudget,
          RSS_FEED_CRAWL_MAX_VALUES.raw_read_budget,
        )
        const result = await processRssFeedsDispatcher({
          cursor: job.data.cursor,
          asOf: asOfDate,
          limit,
          rawBudget: pageRawBudget,
        })
        const nextBudget = remainingBudget - result.count
        const nextRawBudget = Math.max(0, remainingRawBudget - result.rawRowsRead)
        return {
          result,
          ...(result.nextCursor && nextBudget > 0 && nextRawBudget > 0
            ? {
                next: {
                  cursor: result.nextCursor,
                  asOf,
                  remainingBudget: nextBudget,
                  remainingRawBudget: nextRawBudget,
                },
              }
            : {}),
        }
      },
      enqueueNext: (data, options) =>
        enqueueRssContinuation(data, { ...options, ordering: RSS_FEEDS_ORDERING.dispatcher }),
    })
  }),
  backgroundHandler(RSS_FEEDS_FETCH_JOB, job => {
    const rssFeedId = job.data?.rssFeedId
    if (!rssFeedId) throw new Error('RSS feed job .rssFeedId is required')
    const ttl = job.data?.ttl
    const isFinalAttempt = (job.attemptsMade ?? 0) + 1 >= (job.opts?.attempts ?? 1)
    return processFetchRssFeed(rssFeedId, typeof ttl === 'number' ? ttl : undefined, {
      isFinalAttempt,
    })
  }),
  backgroundHandler(RSS_FEEDS_WEBSUB_DISPATCH_JOB, () => processWebsubDispatcher()),
  backgroundHandler(RSS_FEEDS_WEBSUB_REQUEST_JOB, async job => {
    const subscriptionId = job.data?.subscriptionId
    if (!subscriptionId) throw new Error('WebSub request job .subscriptionId is required')
    return { outcome: await requestWebsubSubscription(subscriptionId) }
  }),
  backgroundHandler(RSS_FEEDS_WEBSUB_PING_JOB, async job => {
    try {
      return await pingHubForFeed(job.data)
    } catch (err) {
      return wrapHttpForRetry(err)
    }
  }),
]
