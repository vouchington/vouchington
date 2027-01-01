import { orderingMaxValue } from '@data-stores/valkey-glide-mq/shared-queue-ordering'

/** Shared lane for direct publication effects and their continuations. */
export const POST_PUBLICATION_EFFECTS_ORDERING_KEY = 'post-publication:effects' as const

export const BACKGROUND_ORDERING_CAPS = {
  'image-deletion': 2,
  'image-deletion:recovery': 1,
  'ses-inbound': 1,
  'openai-moderation': 5,
  'post-mentions': 5,
  'story-post-related-url-projections': 1,
  'post-publication': 1,
  'post-publication:effects': 5,
  'post-publication:publisher-type-feeds': 1,
  'vote-aggregation': 10,
  // Each job re-reads a topic's full rating history; operators lower this lane without
  // throttling elections.
  'vote-aggregation:topic-ratings': 10,
  'entity-listeners': 5,
  'entity-listeners:reporting': 1,
  'account-lifecycle': 2,
  'article-sync': 1,
  'community-ban-reconciliation': 1,
  'hacker-news-flags:url': 1,
  'hacker-news-flags:repair': 1,
  'hacker-news-flags:readmission': 1,
  'find-your-friends:dispatch_friends': 1,
  'find-your-friends:sync_facebook': 5,
  'find-your-friends:sync_x': 2,
  'find-your-friends:sync_github': 5,
  'oauth-authorization-exchange': 4,
  'oauth-authorization-exchange:dispatcher': 1,
  notifications: 5,
  'notifications:digest-windows': 1,
  'notifications:digest-schedule': 1,
  'notifications:mark-all-read': 1,
  'notifications:bulk': 1,
  'notifications:copyright-action-reconcile': 1,
  'notifications:post-proof-expiry': 1,
  // First tries, except goodbyes. A failed or held delivery waits in a lane of its own.
  'activitypub:outbound': 5,
  // One lane per server, and one per post under review.
  'activitypub:retry': 1,
  'activitypub:held': 1,
  // Decides what to send and lists servers. Kept apart so slow servers cannot delay it.
  'activitypub:publishing': 2,
  'activitypub:inbound': 4,
  'follower-distributions': 5,
  'rss-feeds': 5,
  'rss-feeds:dispatcher': 1,
  // Hub requests and their sweep. Kept apart so a slow hub cannot delay feed fetches.
  'rss-feeds:websub': 2,
  // Tells our own hub which of our feeds changed.
  'rss-feeds:websub-ping': 2,
  'fediverse-instances': 5,
  'urls-domains-blacklist': 5,
  'urls-domains-blacklist:dispatcher': 1,
  'urls-domains-blacklist:cache-invalidation': 1,
  'sitemaps:post_day_today': 1,
  'sitemaps:post_day_past': 1,
  'sitemaps:indexes': 1,
  'sitemaps:dispatcher': 1,
  'email-digests': 5,
  'email-digests:moderation-summary': 1,
  imports: 10,
  'moderation-signals': 10,
  'hostname-blocking': 2,
  'hostname-blocking:dispatcher': 1,
  'topic-merge:tasks': 1,
  'topic-merge:dispatcher': 1,
  'communities:member-metric-invalidation': 1,
  'landing-page-analytics': 2,
  evals: 1,
  'evals:dispatcher': 1,
  'evals:expiry': 1,
  'evals:repair': 1,
  'evals:retention': 1,
} as const

export function getBackgroundOrderingLimits(key: string): {
  configKey: string
  defaultValue: number
  maxValue: number
} {
  const configKey = key.startsWith('email-digests:moderation-summary:')
    ? 'email-digests:moderation-summary'
    : key.startsWith('notifications:bulk:post:') ||
        key.startsWith('notifications:bulk:rss:') ||
        key.startsWith('notifications:bulk:critical-moderation-alert:')
      ? 'notifications:bulk'
      : key.startsWith('activitypub:retry:')
        ? 'activitypub:retry'
        : key.startsWith('activitypub:held:')
          ? 'activitypub:held'
          : key
  const defaultValue = BACKGROUND_ORDERING_CAPS[configKey as keyof typeof BACKGROUND_ORDERING_CAPS]
  if (defaultValue === undefined) throw new Error(`Unregistered background ordering key: ${key}`)
  return {
    configKey,
    defaultValue,
    maxValue: configKey.startsWith('hacker-news-flags:')
      ? 8
      : configKey === 'notifications:bulk' || configKey === 'email-digests:moderation-summary'
        ? 1
        : orderingMaxValue(defaultValue),
  }
}
