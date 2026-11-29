import onError from '@modules/on-error'
import { refreshMaterializedView as refreshPlatformMaterializedView } from '@vouchington/postgres/views'
import pg from 'pg'
import { beginTransaction, write, writePool } from '../setup.mts'
import { assertWhitelistedSqlIdentifier } from '../sql-fragments.mts'
import { refreshRssFeedCrawlTiersInTransaction } from './sync-rss-feed-fetch-state-tiers.mts'

// Refresh is DDL, so the product's allowlist is injected before its name is interpolated.
const REFRESHABLE_MATERIALIZED_VIEWS = new Set([
  'mv_rss_feed_crawl_tiers',
  'mv_top_hashtags',
  'mv_platform_stats',
  'mv_trending_rss_feeds',
  'mv_trending_communities',
  'mv_community_search_counts',
  'mv_trending_topics',
  'mv_revenue_memberships',
  'mv_revenue_changes',
  'mv_referral_program_link_counts',
])

export async function refreshMaterializedView(viewName: string): Promise<void> {
  if (viewName === 'mv_rss_feed_crawl_tiers') {
    await refreshRssFeedCrawlTiersAndSync()
    return
  }
  if (viewName !== 'mv_platform_stats') {
    const allowedView = assertWhitelistedSqlIdentifier(
      viewName,
      REFRESHABLE_MATERIALIZED_VIEWS,
      'materialized view',
    )
    await write(
      `/* refreshMaterializedView */ REFRESH MATERIALIZED VIEW CONCURRENTLY ${pg.escapeIdentifier(allowedView)}`,
    )
    return
  }
  // lock-reason: keeps the published aggregate stable across shared-database API requests; writer: platform-stats refresh; reader: platform-stats test reservation.
  await refreshPlatformMaterializedView({
    pool: writePool,
    viewName,
    allowedViews: REFRESHABLE_MATERIALIZED_VIEWS,
    reportError: onError,
  })
}

async function refreshRssFeedCrawlTiersAndSync(): Promise<void> {
  await using tx = await beginTransaction()
  await refreshRssFeedCrawlTiersInTransaction(tx)
  await tx.commit()
}
