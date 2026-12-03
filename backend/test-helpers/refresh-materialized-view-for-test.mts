import { assertWhitelistedSqlIdentifier, type PoolClient, writePool } from '@data-stores/psql'
import { checkoutPoolClient } from '@data-stores/psql/checkout-pool-client'
import { refreshMaterializedView } from '@data-stores/psql/migration-runner/refresh-materialized-view'

const REFRESH_ADVISORY_LOCK_NAME = 'refresh-materialized-view'

// These fixture refreshes share the existing test reservation.
const REFRESHABLE_MATERIALIZED_VIEWS = new Set([
  'mv_referral_program_link_counts',
  'mv_top_hashtags',
  'mv_platform_stats',
  'mv_trending_rss_feeds',
  'mv_trending_communities',
  'mv_community_search_counts',
  'mv_trending_topics',
  'mv_revenue_memberships',
  'mv_revenue_changes',
])

/** Wait on the shared refresh key, run `fn` while holding it, then release it. */
async function withMaterializedViewRefreshLockHeldForTest<Result>(
  fn: (client: PoolClient) => Promise<Result>,
): Promise<Result> {
  const client = await checkoutPoolClient(writePool)
  let locked = false
  let actionError: Error | undefined
  let unlockError: Error | undefined
  let result: Result | undefined
  try {
    // lock-reason: prevents stale fixture publication and mid-request stats changes; holders: parallel fixture refreshes, the platform-stats refresher, and platform-stats API tests.
    await client.query(
      '/* refreshMaterializedViewForTest.lock */ SELECT pg_advisory_lock(hashtext($1))',
      [REFRESH_ADVISORY_LOCK_NAME],
    )
    locked = true
    result = await fn(client)
  } catch (err) {
    actionError = toError(err)
  } finally {
    if (locked) unlockError = await unlock(client)
    if (unlockError) client.release(unlockError)
    else client.release()
  }
  if (actionError) throw actionError
  if (unlockError) throw unlockError
  return result as Result
}

export async function refreshMaterializedViewForTest(viewName: string): Promise<void> {
  if (viewName === 'mv_rss_feed_crawl_tiers') {
    await refreshMaterializedView(viewName)
    return
  }
  const quotedView = quoteAllowedView(viewName)
  await withMaterializedViewRefreshLockHeldForTest(async (client: PoolClient) => {
    await client.query(
      `/* refreshMaterializedViewForTest.refresh */ REFRESH MATERIALIZED VIEW CONCURRENTLY ${quotedView}`,
    )
  })
}

function quoteAllowedView(viewName: string): string {
  const allowedView = assertWhitelistedSqlIdentifier(
    viewName,
    REFRESHABLE_MATERIALIZED_VIEWS,
    'materialized view',
  )
  return `"${allowedView}"`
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
