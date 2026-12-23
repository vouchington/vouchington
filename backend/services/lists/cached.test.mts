import { describe, expect, it } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { insertTestList } from '@voucha/test-helpers/entities/lists'
import { captureScopedTestQueries } from '@voucha/test-helpers/query-capture'
import {
  failNextListEviction,
  primeUserListCache,
  refillAfterFirstListEviction,
} from '@voucha/test-helpers/user-list-cache'
import { getListCached } from './cached.mts'
import { getListForWrite, softDeleteList, updateList } from './lists.mts'

async function seedPublicList() {
  const owner = await createTestUser()
  const list = await insertTestList({
    ownerUserId: owner.id,
    name: 'Cached list',
    visibility: 'public',
  })
  await primeUserListCache(list.id, getListCached)
  return { ownerId: owner.id, listId: list.id }
}

describe('list cache', () => {
  it('serves a cached list without a statement', async () => {
    const { listId } = await seedPublicList()

    expect(await captureScopedTestQueries(() => getListCached(listId.toUpperCase()))).toEqual([])
    expect(await getListCached(listId)).toMatchObject({ id: listId, visibility: 'public' })
  })

  it('does not make a list private when its entry cannot be evicted', async () => {
    const { ownerId, listId } = await seedPublicList()
    failNextListEviction(listId)

    await expect(updateList(ownerId, listId, { visibility: 'private' })).rejects.toThrow(
      'Valkey is unavailable',
    )

    expect(await getListForWrite(listId)).toMatchObject({ visibility: 'public' })
  })

  it('evicts an update again after its commit', async () => {
    const { ownerId, listId } = await seedPublicList()
    refillAfterFirstListEviction(listId, getListCached)

    await updateList(ownerId, listId, { visibility: 'private' })

    expect(await getListCached(listId)).toMatchObject({ visibility: 'private' })
  })

  it('does not remove a list when its entry cannot be evicted', async () => {
    const { ownerId, listId } = await seedPublicList()
    failNextListEviction(listId)

    await expect(softDeleteList(ownerId, listId)).rejects.toThrow('Valkey is unavailable')

    expect(await getListForWrite(listId)).not.toBeNull()
  })

  it('evicts a removal again after its commit', async () => {
    const { ownerId, listId } = await seedPublicList()
    refillAfterFirstListEviction(listId, getListCached)

    await softDeleteList(ownerId, listId)

    expect(await getListCached(listId)).toBeNull()
  })
})
