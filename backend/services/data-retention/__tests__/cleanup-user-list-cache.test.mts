import { describe, expect, it } from 'vitest'
import { beginTransaction, createTestUserDirect } from '@voucha/test-helpers'
import { insertTestList } from '@voucha/test-helpers/entities/lists'
import {
  failNextListEviction,
  primeUserListCache,
  refillAfterFirstListEviction,
} from '@voucha/test-helpers/user-list-cache'
import { getListCached } from '@services/lists/cached'
import { getListForWrite } from '@services/lists/lists'
import { cleanupUserListRows } from '../cleanup-user-cascade-rows.mts'

async function seedPublicList() {
  const owner = await createTestUserDirect()
  const list = await insertTestList({
    ownerUserId: owner.id,
    name: 'Purged list',
    visibility: 'public',
  })
  await primeUserListCache(list.id, getListCached)
  const purge = async () => {
    await using query = await beginTransaction()
    await cleanupUserListRows(query, owner.id, 10)
    await query.commit()
  }
  return { listId: list.id, purge }
}

describe('user list retention cache', () => {
  it('keeps a list when its entry cannot be evicted', async () => {
    const { listId, purge } = await seedPublicList()
    failNextListEviction(listId)

    await expect(purge()).rejects.toThrow('Valkey is unavailable')

    expect(await getListForWrite(listId)).not.toBeNull()
  })

  it('evicts a purged list again after the commit', async () => {
    const { listId, purge } = await seedPublicList()
    refillAfterFirstListEviction(listId, getListCached)

    await purge()

    expect(await getListCached(listId)).toBeNull()
  })
})
