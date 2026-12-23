import { describe, expect, it } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { insertTestList } from '@voucha/test-helpers/entities/lists'
import {
  failNextListEviction,
  primeUserListCache,
  refillAfterFirstListEviction,
} from '@voucha/test-helpers/user-list-cache'
import { getListCached } from '@services/lists/cached'
import { getListForWrite } from '@services/lists/lists'
import { processUserDeletionPhaseBatch } from './delete-phases.mts'

async function seedPublicList() {
  const owner = await createTestUser()
  const list = await insertTestList({
    ownerUserId: owner.id,
    name: 'Erased list',
    visibility: 'public',
  })
  await primeUserListCache(list.id, getListCached)
  const removeLists = () =>
    processUserDeletionPhaseBatch({
      phase: 'user-relations',
      userId: owner.id,
      requestId: crypto.randomUUID(),
      processingAttemptId: crypto.randomUUID(),
      batchSize: 10,
    })
  return { listId: list.id, removeLists }
}

describe('account deletion list cache', () => {
  it('keeps a list when its entry cannot be evicted', async () => {
    const { listId, removeLists } = await seedPublicList()
    failNextListEviction(listId)

    await expect(removeLists()).rejects.toThrow('Valkey is unavailable')

    expect(await getListForWrite(listId)).not.toBeNull()
  })

  it('evicts a removed list again after the commit', async () => {
    const { listId, removeLists } = await seedPublicList()
    refillAfterFirstListEviction(listId, getListCached)

    await removeLists()

    expect(await getListCached(listId)).toBeNull()
  })
})
