import { createBackgroundBulkEnqueue, createBackgroundEnqueue } from '@queues/background/enqueues'
import {
  RSS_FEEDS_DISPATCH_JOB,
  RSS_FEEDS_FETCH_JOB,
  RSS_FEEDS_WEBSUB_DISPATCH_JOB,
  RSS_FEEDS_WEBSUB_PING_JOB,
  RSS_FEEDS_WEBSUB_REQUEST_JOB,
} from '@queues/background/enqueues/rss-feeds-jobs'
import type { EnqueueReturnType } from '@voucha/types'
import type { RssFeedPublicationTarget } from '@voucha/types/rss-feed-publication'
import { RSS_FEEDS_ORDERING } from './config.mts'

/**
 * `dispatch` (the default) is the dispatcher's backlog key. `request` is for a fetch someone asked
 * for now (user refresh, redirect target, new feed): it must not be swallowed by a queued
 * low-priority backlog job, and repeats of it still collapse while one is queued.
 */
type FetchRssFeedDeduplicationScope = 'dispatch' | 'request'

type FetchRssFeedInput = {
  rssFeedId: string
  ttl?: number
  skipDeduplication?: boolean
  deduplicationScope?: FetchRssFeedDeduplicationScope
}

const buildRssFeedJobId = (
  rssFeedId: string,
  scope: FetchRssFeedDeduplicationScope = 'dispatch',
) => (scope === 'request' ? `rss-feed-request__${rssFeedId}` : `rss-feed__${rssFeedId}`)

const enqueueBulkFetchRssFeedJobs = createBackgroundBulkEnqueue(
  RSS_FEEDS_FETCH_JOB,
  (data: FetchRssFeedInput) => ({
    data: { rssFeedId: data.rssFeedId, ttl: data.ttl },
    opts: {
      // `simple` dedup skips a feed while its fetch job is waiting, active, or retrying and admits
      // it again once that job completes or fails, so a backlogged feed is queued once, not once
      // per dispatch tick. The SLA flows to the worker as job.data.ttl and is enforced separately
      // by the worker's staleness check (getRssFeedByIdToFetch with job.data.ttl).
      // A failed due crawl stamps last_fetch_failed_at on its final attempt so the failing lane
      // retries it on retry_interval_ms. A requested fetch keeps its own key so a low-priority backlog job
      // never swallows it; repeated requests still collapse while one is queued.
      ...(data.skipDeduplication
        ? {}
        : {
            deduplication: {
              id: buildRssFeedJobId(data.rssFeedId, data.deduplicationScope),
              mode: 'simple' as const,
            },
          }),
    },
  }),
)

const enqueueDispatchRssFeedsJob = createBackgroundEnqueue(RSS_FEEDS_DISPATCH_JOB)

export const enqueueBulkFetchRssFeeds = (
  rssFeedIds: string[],
  opts?: {
    ttl?: number
    priority?: number
    skipDeduplication?: boolean
    deduplicationScope?: FetchRssFeedDeduplicationScope
  },
): EnqueueReturnType => {
  const { ttl, priority, skipDeduplication, deduplicationScope } = opts ?? {}
  const inputs = rssFeedIds.map(rssFeedId => ({
    rssFeedId,
    ttl,
    skipDeduplication,
    deduplicationScope,
  }))
  return enqueueBulkFetchRssFeedJobs(inputs, priority === undefined ? {} : { priority })
}

export function enqueueDispatchRssFeeds(): EnqueueReturnType {
  return enqueueDispatchRssFeedsJob({}, { ordering: RSS_FEEDS_ORDERING.dispatcher })
}

export const enqueueBulkWebsubRequests = createBackgroundBulkEnqueue(
  RSS_FEEDS_WEBSUB_REQUEST_JOB,
  (subscriptionId: string) => ({
    data: { subscriptionId },
    opts: {
      ordering: RSS_FEEDS_ORDERING.websub,
      deduplication: { id: `rss-feed-websub__${subscriptionId}`, mode: 'simple' as const },
    },
  }),
)

const enqueueDispatchWebsubRequestsJob = createBackgroundEnqueue(RSS_FEEDS_WEBSUB_DISPATCH_JOB)

export function enqueueDispatchWebsubRequests(): EnqueueReturnType {
  return enqueueDispatchWebsubRequestsJob({}, { ordering: RSS_FEEDS_ORDERING.websub })
}

const enqueueBulkWebsubPingJobs = createBackgroundBulkEnqueue(
  RSS_FEEDS_WEBSUB_PING_JOB,
  ({ target, windowEndsAt, delay }: WebsubPingInput) => ({
    data: target,
    opts: {
      delay,
      ordering: RSS_FEEDS_ORDERING.websubPing,
      deduplication: { id: buildWebsubPingId(target, windowEndsAt), mode: 'simple' as const },
    },
  }),
)

type WebsubPingInput = { target: RssFeedPublicationTarget; windowEndsAt: number; delay: number }

function buildWebsubPingId(target: RssFeedPublicationTarget, windowEndsAt: number): string {
  const entity = 'id' in target ? `__${target.id}` : ''
  const postType = 'postType' in target ? `__${target.postType}` : ''
  return `websub-ping__${target.scope}${entity}${postType}__${windowEndsAt}`
}

/**
 * Pings once per feed for all changes in one window, `settleMs` after the window ends. The window is
 * part of the key, so a change made while an earlier ping waits gets a later ping of its own. The
 * earlier one may run before the caches show that change.
 */
export function enqueueBulkWebsubPings(
  targets: RssFeedPublicationTarget[],
  { windowMs, settleMs }: { windowMs: number; settleMs: number },
): EnqueueReturnType {
  const now = Date.now()
  const windowEndsAt = (Math.floor(now / windowMs) + 1) * windowMs
  const delay = windowEndsAt - now + settleMs
  return enqueueBulkWebsubPingJobs(targets.map(target => ({ target, windowEndsAt, delay })))
}
