import { HACKER_NEWS_FLAGS_DOMAIN, HACKER_NEWS_FLAGS_JOBS } from './hacker-news-flags-jobs.mts'
import { EVALS_DOMAIN, EVALS_JOBS } from './evals-jobs.mts'
import { IMAGE_DELETION_DOMAIN, IMAGE_DELETION_JOBS } from './image-deletion-jobs.mts'
import { BACKGROUND_DOMAINS, type BackgroundDomain } from '../config.mts'
import type { BackgroundDomainDefinition, BackgroundJobDefinition } from '../types.mts'
import { ACCOUNT_LIFECYCLE_DOMAIN, ACCOUNT_LIFECYCLE_JOBS } from './account-lifecycle-jobs.mts'
import { ACTIVITYPUB_DOMAIN } from './activitypub-domain.mts'
import { ACTIVITYPUB_JOBS } from './activitypub-jobs.mts'
import { FIND_YOUR_FRIENDS_DOMAIN, FIND_YOUR_FRIENDS_JOBS } from './find-your-friends-jobs.mts'
import { ARTICLE_SYNC_DOMAIN, ARTICLE_SYNC_JOBS } from './article-sync-jobs.mts'
import {
  BLUESKY_FOLLOW_PROPAGATION_DOMAIN,
  BLUESKY_FOLLOW_PROPAGATION_JOBS,
} from './bluesky-follow-propagation-jobs.mts'
import { COMMUNITIES_DOMAIN, COMMUNITIES_JOBS } from './communities-jobs.mts'
import { EMAIL_DIGESTS_DOMAIN } from './email-digests-domain.mts'
import { EMAIL_DIGESTS_JOBS } from './email-digests-jobs.mts'
import { ENTITY_LISTENERS_DOMAIN, ENTITY_LISTENERS_JOBS } from './entity-listeners-jobs.mts'
import {
  FOLLOWER_DISTRIBUTIONS_DOMAIN,
  FOLLOWER_DISTRIBUTIONS_JOBS,
} from './follower-distributions-jobs.mts'
import {
  LANDING_PAGE_ANALYTICS_DOMAIN,
  LANDING_PAGE_ANALYTICS_JOBS,
} from './landing-page-analytics-jobs.mts'
import { IMPORTS_DOMAIN, IMPORTS_JOBS } from './imports-jobs.mts'
import { MODERATION_SIGNALS_DOMAIN, MODERATION_SIGNALS_JOBS } from './moderation-signals-jobs.mts'
import { HOSTNAME_BLOCKING_DOMAIN, HOSTNAME_BLOCKING_JOBS } from './hostname-blocking-jobs.mts'
import { NOTIFICATIONS_DOMAIN } from './notifications-domain.mts'
import {
  COMMUNITY_BAN_DOMAIN,
  COMMUNITY_BAN_SWEEP_JOB,
  RECONCILE_COMMUNITY_BAN_JOB,
} from './community-ban-reconciliation-jobs.mts'
import { NOTIFICATIONS_JOBS } from './notifications-jobs.mts'
import {
  OAUTH_AUTHORIZATION_EXCHANGE_DOMAIN,
  OAUTH_AUTHORIZATION_EXCHANGE_JOBS,
} from './oauth-authorization-exchange-jobs.mts'
import { OPENAI_MODERATION_DOMAIN, OPENAI_MODERATION_JOBS } from './openai-moderation-jobs.mts'
import { POST_MENTIONS_DOMAIN, POST_MENTIONS_JOBS } from './post-mentions-jobs.mts'
import { POST_PUBLICATION_DOMAIN, POST_PUBLICATION_JOBS } from './post-publication-jobs.mts'
import { assertRegistryInvariants } from './registry-invariants.mts'
import { RSS_FEEDS_DOMAIN, RSS_FEEDS_JOBS } from './rss-feeds-jobs.mts'
import {
  FEDIVERSE_INSTANCES_DOMAIN,
  FEDIVERSE_INSTANCES_JOBS,
} from './fediverse-instances-jobs.mts'
import { SES_INBOUND_DOMAIN, SES_INBOUND_JOBS } from './ses-inbound-jobs.mts'
import { SITEMAPS_DOMAIN, SITEMAPS_JOBS } from './sitemaps-jobs.mts'
import {
  STORY_POST_RELATED_URL_PROJECTIONS_DOMAIN,
  STORY_POST_RELATED_URL_PROJECTIONS_JOBS,
} from './story-post-related-url-projections-jobs.mts'
import {
  URLS_DOMAINS_BLACKLIST_DOMAIN,
  URLS_DOMAINS_BLACKLIST_JOBS,
} from './urls-domains-blacklist-jobs.mts'
import { VOTE_AGGREGATION_DOMAIN, VOTE_AGGREGATION_JOBS } from './vote-aggregation-jobs.mts'
import { TOPIC_MERGE_DOMAIN, TOPIC_MERGE_JOBS } from './topic-merge-jobs.mts'

/** The single source of truth for what the `background` queue runs: domains and their jobs. */
const BACKGROUND_DOMAIN_DEFINITIONS: readonly BackgroundDomainDefinition[] = [
  IMAGE_DELETION_DOMAIN,
  SES_INBOUND_DOMAIN,
  OPENAI_MODERATION_DOMAIN,
  POST_MENTIONS_DOMAIN,
  STORY_POST_RELATED_URL_PROJECTIONS_DOMAIN,
  POST_PUBLICATION_DOMAIN,
  VOTE_AGGREGATION_DOMAIN,
  ENTITY_LISTENERS_DOMAIN,
  ACCOUNT_LIFECYCLE_DOMAIN,
  ARTICLE_SYNC_DOMAIN,
  COMMUNITY_BAN_DOMAIN,
  HACKER_NEWS_FLAGS_DOMAIN,
  FIND_YOUR_FRIENDS_DOMAIN,
  OAUTH_AUTHORIZATION_EXCHANGE_DOMAIN,
  NOTIFICATIONS_DOMAIN,
  ACTIVITYPUB_DOMAIN,
  FOLLOWER_DISTRIBUTIONS_DOMAIN,
  BLUESKY_FOLLOW_PROPAGATION_DOMAIN,
  RSS_FEEDS_DOMAIN,
  FEDIVERSE_INSTANCES_DOMAIN,
  URLS_DOMAINS_BLACKLIST_DOMAIN,
  SITEMAPS_DOMAIN,
  EMAIL_DIGESTS_DOMAIN,
  IMPORTS_DOMAIN,
  MODERATION_SIGNALS_DOMAIN,
  HOSTNAME_BLOCKING_DOMAIN,
  TOPIC_MERGE_DOMAIN,
  COMMUNITIES_DOMAIN,
  LANDING_PAGE_ANALYTICS_DOMAIN,
  EVALS_DOMAIN,
]

export const BACKGROUND_JOBS: readonly BackgroundJobDefinition[] = [
  ...IMAGE_DELETION_JOBS,
  ...SES_INBOUND_JOBS,
  ...OPENAI_MODERATION_JOBS,
  ...POST_MENTIONS_JOBS,
  ...STORY_POST_RELATED_URL_PROJECTIONS_JOBS,
  ...POST_PUBLICATION_JOBS,
  ...VOTE_AGGREGATION_JOBS,
  ...ENTITY_LISTENERS_JOBS,
  ...ACCOUNT_LIFECYCLE_JOBS,
  ...ARTICLE_SYNC_JOBS,
  RECONCILE_COMMUNITY_BAN_JOB,
  COMMUNITY_BAN_SWEEP_JOB,
  ...HACKER_NEWS_FLAGS_JOBS,
  ...FIND_YOUR_FRIENDS_JOBS,
  ...OAUTH_AUTHORIZATION_EXCHANGE_JOBS,
  ...NOTIFICATIONS_JOBS,
  ...ACTIVITYPUB_JOBS,
  ...FOLLOWER_DISTRIBUTIONS_JOBS,
  ...BLUESKY_FOLLOW_PROPAGATION_JOBS,
  ...RSS_FEEDS_JOBS,
  ...FEDIVERSE_INSTANCES_JOBS,
  ...URLS_DOMAINS_BLACKLIST_JOBS,
  ...SITEMAPS_JOBS,
  ...EMAIL_DIGESTS_JOBS,
  ...IMPORTS_JOBS,
  ...MODERATION_SIGNALS_JOBS,
  ...HOSTNAME_BLOCKING_JOBS,
  ...TOPIC_MERGE_JOBS,
  ...COMMUNITIES_JOBS,
  ...LANDING_PAGE_ANALYTICS_JOBS,
  ...EVALS_JOBS,
]

const jobsByName = new Map(BACKGROUND_JOBS.map(job => [job.name, job]))

assertRegistryInvariants(BACKGROUND_JOBS, BACKGROUND_DOMAIN_DEFINITIONS, BACKGROUND_DOMAINS)

export function getBackgroundJob(name: string): BackgroundJobDefinition | undefined {
  return jobsByName.get(name)
}

export function getBackgroundJobNames(domain: BackgroundDomain): string[] {
  return BACKGROUND_JOBS.flatMap(job => (job.domain === domain ? [job.name] : []))
}

/** The shared worker's concurrency: the combined load of every domain it replaced. */
export function getBackgroundWorkerBaseline(): number {
  return BACKGROUND_DOMAIN_DEFINITIONS.reduce(
    (total, domain) =>
      total + (domain.workerConcurrency === 'shared' ? 0 : domain.workerConcurrency),
    0,
  )
}
