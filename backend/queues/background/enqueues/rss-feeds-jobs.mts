import { pagedDispatchJobOptions } from '@data-stores/valkey-glide-mq/paged-dispatcher'
import type { RssFeedPublicationTarget } from '@voucha/types/rss-feed-publication'
import { PRIORITY_DISPATCH, PRIORITY_TASK } from '../config.mts'
import { defineBackgroundDomain, defineBackgroundJob } from './define-job.mts'

// Feed fetches share the domain lane; the dispatcher has a separate singleton lane.
export const RSS_FEEDS_DOMAIN = defineBackgroundDomain({
  domain: 'rss-feeds',
  deferral: 'job',
  workerConcurrency: 5,
})

const DEFAULTS = {
  attempts: 3,
  backoff: { type: 'exponential', delay: 5000, jitter: 0.5 },
  removeOnComplete: 100,
  removeOnFail: 100,
} as const

export type RssFeedFetchData = { rssFeedId: string; ttl?: number }
type RssFeedsDispatchData = {
  cursor?: {
    lane: number
    afterId: string
    afterLastSucceededAt?: string | null
    afterLastFailedAt?: string
  }
  asOf?: string
  /** Feed admissions left in this sweep; each continuation reads one bounded page. */
  remainingBudget?: number
  /** Raw state-table rows left to scan across continuations in this sweep. */
  remainingRawBudget?: number
}

export const RSS_FEEDS_FETCH_JOB = defineBackgroundJob<RssFeedFetchData>(RSS_FEEDS_DOMAIN, {
  name: 'fetchRssFeed',
  priority: PRIORITY_TASK,
  ...DEFAULTS,
})
export const RSS_FEEDS_DISPATCH_JOB = defineBackgroundJob<RssFeedsDispatchData>(RSS_FEEDS_DOMAIN, {
  name: 'dispatchRssFeeds',
  priority: PRIORITY_DISPATCH,
  ...DEFAULTS,
  ...pagedDispatchJobOptions('rss'),
})

export type RssFeedWebsubRequestData = { subscriptionId: string }

export const RSS_FEEDS_WEBSUB_REQUEST_JOB = defineBackgroundJob<RssFeedWebsubRequestData>(
  RSS_FEEDS_DOMAIN,
  { name: 'requestRssFeedWebsubSubscription', priority: PRIORITY_TASK, ...DEFAULTS },
)
export const RSS_FEEDS_WEBSUB_DISPATCH_JOB = defineBackgroundJob(RSS_FEEDS_DOMAIN, {
  name: 'dispatchRssFeedWebsubRequests',
  priority: PRIORITY_DISPATCH,
  ...DEFAULTS,
})

export const RSS_FEEDS_WEBSUB_PING_JOB = defineBackgroundJob<RssFeedPublicationTarget>(
  RSS_FEEDS_DOMAIN,
  { name: 'pingWebsubHub', priority: PRIORITY_TASK, ...DEFAULTS },
)

export const RSS_FEEDS_JOBS = [
  RSS_FEEDS_FETCH_JOB,
  RSS_FEEDS_DISPATCH_JOB,
  RSS_FEEDS_WEBSUB_REQUEST_JOB,
  RSS_FEEDS_WEBSUB_DISPATCH_JOB,
  RSS_FEEDS_WEBSUB_PING_JOB,
] as const
