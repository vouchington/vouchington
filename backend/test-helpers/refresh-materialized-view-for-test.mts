import { type PoolClient, writePool } from '@data-stores/psql'
import { refreshMaterializedView } from '@data-stores/psql/migration-runner/refresh-materialized-view'

const REFRESH_ADVISORY_LOCK_NAME = 'refresh-materialized-view'

/** Wait for the platform-stats refresh reservation before refreshing its snapshot. */
async function withMaterializedViewRefreshLockHeldForTest<Result>(
  fn: (client: PoolClient) => Promise<Result>,
): Promise<Result> {
  const client = await writePool.connect()
  let locked = false
  let actionError: Error | undefined
  let unlockError: Error | undefined
  let result: Result | undefined
  try {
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
  if (viewName !== 'mv_platform_stats') {
    await refreshMaterializedView(viewName)
    return
  }
  await withMaterializedViewRefreshLockHeldForTest(async client => {
    await client.query(
      '/* refreshMaterializedViewForTest.refresh */ REFRESH MATERIALIZED VIEW CONCURRENTLY "mv_platform_stats"',
    )
  })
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
