import { type PoolClient, writePool } from '@data-stores/psql'
import { checkoutPoolClient } from '@data-stores/psql/checkout-pool-client'
import { refreshMaterializedView } from '@data-stores/psql/migration-runner/refresh-materialized-view'

const REFRESH_ADVISORY_LOCK_NAME = 'refresh-materialized-view'

/** Wait on the shared refresh key, run `fn` while holding it, then release it. */
export async function withMaterializedViewRefreshLockHeldForTest(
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

const views = [
  { name: 'mv_referral_program_link_counts' },
  { name: 'mv_top_hashtags' },
  { name: 'mv_trending_communities' },
  { name: 'mv_community_search_counts' },
  { name: 'mv_trending_topics' },
] as const

function refreshQueryForView(viewName: string): (client: PoolClient) => Promise<unknown> {
  const view = views.find(item => item.name === viewName)
  if (!view) throw new Error(`Invalid materialized view: ${viewName}`)
  return (client: PoolClient) =>
    client.query(
      `/* refreshMaterializedViewForTest.refresh */ REFRESH MATERIALIZED VIEW CONCURRENTLY "${view.name}"`,
    )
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
