import { onTestFinished } from 'vitest'
import { testCacheReads } from '@data-stores/valkey/cache'
import { observeTestPostgresQueryPools } from './postgres-query-pool-observer.mts'

/** The pools that ran the marked statement while every cache lookup missed. */
export async function fillPools(marker: string, fill: () => Promise<unknown>) {
  testCacheReads!.setBypass(true)
  onTestFinished(() => testCacheReads!.setBypass(false))
  const { pools } = await observeTestPostgresQueryPools(`/* ${marker} */`, fill)
  return pools
}
