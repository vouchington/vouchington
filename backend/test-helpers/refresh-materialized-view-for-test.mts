import { type PoolClient, writePool } from '@data-stores/psql'
import { checkoutPoolClient } from '@data-stores/psql/checkout-pool-client'
import { refreshMaterializedView } from '@data-stores/psql/migration-runner/refresh-materialized-view'

const REFRESH_ADVISORY_LOCK_NAME = 'refresh-materialized-view'

/** Wait on the shared refresh key, run `fn` while holding it, then release it. */
async function withMaterializedViewRefreshLockHeldForTest(
  fn: (client: PoolClient) => Promise<unknown>,
): Promise<void> {
  const client = await checkoutPoolClient(writePool)
  let locked = false
  let actionError: Error | undefined
  let unlockError: Error | undefined
  try {
    // lock-reason: prevents stale fixture publication and mid-request stats changes; holders: parallel fixture refreshes, the platform-stats refresher, and platform-stats API tests.
    await client.query(
      '/* refreshMaterializedViewForTest.lock */ SELECT pg_advisory_lock(hashtext($1))',
      [REFRESH_ADVISORY_LOCK_NAME],
    )
    locked = true
    await fn(client)
  } catch (err) {
    actionError = toError(err)
  } finally {
    if (locked) unlockError = await unlock(client)
    if (unlockError) client.release(unlockError)
    else client.release()
  }
  if (actionError) throw actionError
  if (unlockError) throw unlockError
}

export async function refreshMaterializedViewForTest(viewName: string): Promise<void> {
  if (viewName === 'mv_rss_feed_crawl_tiers') {
    await refreshMaterializedView(viewName)
    return
  }
  await withMaterializedViewRefreshLockHeldForTest(refreshQueryForView(viewName))
}

function refreshQueryForView(viewName: string): (client: PoolClient) => Promise<unknown> {
  switch (viewName) {
    case 'mv_referral_program_link_counts':
      return (client: PoolClient) =>
        client.query(
          '/* refreshMaterializedViewForTest.refresh */ REFRESH MATERIALIZED VIEW CONCURRENTLY "mv_referral_program_link_counts"',
        )
    case 'mv_top_hashtags':
      return (client: PoolClient) =>
        client.query(
          '/* refreshMaterializedViewForTest.refresh */ REFRESH MATERIALIZED VIEW CONCURRENTLY "mv_top_hashtags"',
        )
    case 'mv_platform_stats':
      return (client: PoolClient) =>
        client.query(
          '/* refreshMaterializedViewForTest.refresh */ REFRESH MATERIALIZED VIEW CONCURRENTLY "mv_platform_stats"',
        )
    case 'mv_trending_rss_feeds':
      return (client: PoolClient) =>
        client.query(
          '/* refreshMaterializedViewForTest.refresh */ REFRESH MATERIALIZED VIEW CONCURRENTLY "mv_trending_rss_feeds"',
        )
    case 'mv_trending_communities':
      return (client: PoolClient) =>
        client.query(
          '/* refreshMaterializedViewForTest.refresh */ REFRESH MATERIALIZED VIEW CONCURRENTLY "mv_trending_communities"',
        )
    case 'mv_community_search_counts':
      return (client: PoolClient) =>
        client.query(
          '/* refreshMaterializedViewForTest.refresh */ REFRESH MATERIALIZED VIEW CONCURRENTLY "mv_community_search_counts"',
        )
    case 'mv_trending_topics':
      return (client: PoolClient) =>
        client.query(
          '/* refreshMaterializedViewForTest.refresh */ REFRESH MATERIALIZED VIEW CONCURRENTLY "mv_trending_topics"',
        )
    case 'mv_revenue_memberships':
      return (client: PoolClient) =>
        client.query(
          '/* refreshMaterializedViewForTest.refresh */ REFRESH MATERIALIZED VIEW CONCURRENTLY "mv_revenue_memberships"',
        )
    case 'mv_revenue_changes':
      return (client: PoolClient) =>
        client.query(
          '/* refreshMaterializedViewForTest.refresh */ REFRESH MATERIALIZED VIEW CONCURRENTLY "mv_revenue_changes"',
        )
    default:
      throw new Error(`Invalid materialized view: ${viewName}`)
  }
}

async function unlock(client: PoolClient): Promise<Error | undefined> {
  try {
    const result = await client.query<{ unlocked: boolean }>(
      '/* refreshMaterializedViewForTest.unlock */ SELECT pg_advisory_unlock(hashtext($1)) AS unlocked',
      [REFRESH_ADVISORY_LOCK_NAME],
    )
    if (result.rows[0]?.unlocked) return undefined
    return new Error('Materialized view advisory lock was not held at release')
  } catch (err) {
    return toError(err)
  }
}

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error))
}
