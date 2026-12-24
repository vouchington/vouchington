import { randomUUID } from 'node:crypto'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { bloomValkeyClient, ValkeyBloomFilter } from '@data-stores/valkey'
import { normalizeKey } from '@ts-shared/utils/strings'
import { updateCommunityAndSetArchiveState } from '../communities/archive.mts'
import { updateUsername } from '../my/identity.mts'
import { upsertSystemUser } from '../users/system-users.mts'
import { createTestUser, createTestUserDirect, insertTestCommunity } from '@voucha/test-helpers'
import { readBloomTestPageSize } from '@voucha/test-helpers/bloom-rebuild-recording'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import {
  runAfterPostgresWriteForTest,
  runBeforePostgresStatementForTest,
} from '@voucha/test-helpers/injected-failures'
import { backfillUsersBloomFilter } from './backfill-entity-filters.mts'
import { entityBloomReadyKey, type EntityBloomFilterType } from './bloom-filter-repair.mts'
import { entityCacheBloomFilters } from './bloom-filter-instances.mts'
import { entityCacheWorkConfig } from './work-limits.mts'

/**
 * Give this file its own filter for one entity type, ready and empty: the shared one is written by
 * every test process, so a key found there proves nothing and a rebuild of it would race them.
 */
async function useOwnFilter(entityType: EntityBloomFilterType) {
  const shared = entityCacheBloomFilters[entityType]
  const name = `${entityType}-moves-${randomUUID()}`
  const filter = new ValkeyBloomFilter({
    name,
    capacity: 100_000,
    errorRate: 0.000_001,
    client: bloomValkeyClient,
  })
  const readyKey = `bloom-filter:${name}:ready`
  // Adds skip a filter that does not exist yet, so build an empty one first.
  await filter.rebuildFromStream(seedBatch(), 100_000)
  await bloomValkeyClient.set(readyKey, '1')
  entityCacheBloomFilters[entityType] = filter
  onTestFinished(async () => {
    entityCacheBloomFilters[entityType] = shared
    await bloomValkeyClient.unlink([`bloom-filter:${name}`, readyKey])
  })
  return async (key: string) => (await filter.mexistsIfReady(readyKey, [normalizeKey(key)]))[0]
}

async function* seedBatch() {
  yield ['seed']
}

const freshName = (prefix: string) => `${prefix}-${randomUUID().slice(0, 12)}`

describe('entity Bloom keys that move between rows', () => {
  it('adds a new username before any listener job runs', async () => {
    const user = await createTestUser()
    const has = await useOwnFilter('users')
    const username = freshName('renamed')
    expect(await has(username)).toBe(false)

    await updateUsername(user.id, username)

    expect(await has(username)).toBe(true)
  })

  it('keeps a username that moves to an already read page during a rebuild', async () => {
    const pageSize = await readBloomTestPageSize('users')
    const taker = await createTestUser()
    // A page of users between the two, so no page holds both.
    for (let index = 0; index < pageSize; index++) await createTestUser()
    const holder = await createTestUser()
    const has = await useOwnFilter('users')
    onTestFinished(
      overrideDynamicConfigFieldsForTest(entityCacheWorkConfig, {
        bloom_backfill_batch_size: pageSize,
      }),
    )
    // The rebuild marks the shared entity filter ready; this test rebuilds only its own.
    const set = bloomValkeyClient.set
    const setSpy = vi.spyOn(bloomValkeyClient, 'set').mockImplementation(async (key, ...rest) => {
      if (key === entityBloomReadyKey('users')) return 'OK'
      return Reflect.apply(set, bloomValkeyClient, [key, ...rest])
    })
    onTestFinished(() => setSpy.mockRestore())
    let moved = false
    onTestFinished(
      runAfterPostgresWriteForTest(async (statement, _values, { rows }) => {
        if (moved || !statement.includes('readUserBloomKeyPage')) return
        if (!rows.some(row => row.id === taker.id)) return
        moved = true
        await updateUsername(holder.id, freshName('released'))
        await updateUsername(taker.id, holder.username!)
      }),
    )

    await backfillUsersBloomFilter()

    expect(moved).toBe(true)
    expect(await has(holder.username!)).toBe(true)
  })

  it('adds a reserved username when a system user reclaims it', async () => {
    const username = freshName('reclaimed-by-system')
    await createTestUserDirect({ username })
    const has = await useOwnFilter('users')

    await upsertSystemUser(username)

    expect(await has(username)).toBe(true)
  })

  it('adds a community slug only after the change that claims it commits', async () => {
    const owner = await createTestUser({ administrator: true })
    const community = await insertTestCommunity({ createdById: owner.id })
    const has = await useOwnFilter('communities')
    const slug = freshName('moved')
    let presentBeforeCommit: boolean | null | undefined
    onTestFinished(
      runBeforePostgresStatementForTest('archiveCommunities', async () => {
        presentBeforeCommit = await has(slug)
      }),
    )

    await updateCommunityAndSetArchiveState(owner, community.id, { slug }, true)

    expect(presentBeforeCommit).toBe(false)
    expect(await has(slug)).toBe(true)
  })
})
