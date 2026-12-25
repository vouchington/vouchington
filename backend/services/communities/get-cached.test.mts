import { beforeAll, describe, expect, it } from 'vitest'
import { createTestUser, insertTestCommunity } from '@voucha/test-helpers'
import { observeTestPostgresQueryPools } from '@voucha/test-helpers/postgres-query-pool-observer'
import type { PrivateUser } from '@services/users/types'
import { getCommunityByAnyCachedBatch } from './get-cached.mts'
import { loadCommunityForViewer } from './get.mts'
import { updateCommunity } from './update.mts'
import { deleteCommunity } from './delete.mts'
import { updateUserFields } from '@services/users/update-fields'
import { deleteUserForTest } from '@voucha/test-helpers/services/users/delete-test-support'
import { settleCacheFills } from '@voucha/test-helpers/settle-cache-fills'

const FETCH_MARKER = '/* getCommunitiesByAny'

async function countFetches<Result>(operation: () => Promise<Result>) {
  let fetches = 0
  const { result } = await observeTestPostgresQueryPools(FETCH_MARKER, operation, () => {
    fetches += 1
  })
  return { result, fetches }
}

describe('community entity cache', () => {
  let owner: PrivateUser
  let admin: PrivateUser

  beforeAll(async () => {
    owner = await createTestUser()
    admin = await createTestUser({ administrator: true })
  })

  it('serves a warm lookup by id or slug without a query and returns Date timestamps', async () => {
    const community = await insertTestCommunity({ createdById: owner.id })
    await settleCacheFills(async () => {
      await getCommunityByAnyCached(community.id)
      await getCommunityByAnyCached(community.slug)
    })

    const { result, fetches } = await countFetches(() =>
      Promise.all([getCommunityByAnyCached(community.id), getCommunityByAnyCached(community.slug)]),
    )

    expect(fetches).toBe(0)
    expect(result.map(found => found?.id)).toEqual([community.id, community.id])
    expect(result[0]?.created_at).toBeInstanceOf(Date)
    expect(result[0]?.owner?.id).toBe(owner.id)
  })

  it('resolves a cold mixed batch with one statement', async () => {
    const [first, second, third] = await Promise.all([
      insertTestCommunity({ createdById: owner.id }),
      insertTestCommunity({ createdById: owner.id }),
      insertTestCommunity({ createdById: owner.id }),
    ])

    const { result, fetches } = await countFetches(() =>
      getCommunityByAnyCachedBatch([
        first.id,
        second.slug,
        third.id,
        `missing-${crypto.randomUUID()}`,
      ]),
    )

    expect(fetches).toBe(1)
    expect(result.map(found => found?.id ?? null)).toEqual([first.id, second.id, third.id, null])
  })

  it('serves a signed-out viewer from the cache without a community query', async () => {
    const community = await insertTestCommunity({ createdById: owner.id, visibility: 'public' })
    await settleCacheFills(() => loadCommunityForViewer(null, community.slug))

    const { result, fetches } = await countFetches(() =>
      loadCommunityForViewer(null, community.slug),
    )

    expect(fetches).toBe(0)
    expect(result.community.id).toBe(community.id)
    expect(result.membership).toBeNull()
  })

  it('keeps the viewer check after the fetch for a private community', async () => {
    const community = await insertTestCommunity({ createdById: owner.id, visibility: 'private' })
    await getCommunityByAnyCached(community.id)

    await expect(loadCommunityForViewer(null, community.id)).rejects.toMatchObject({ status: 404 })
  })

  it('shows a slug change immediately: the old slug stops resolving and the new one resolves', async () => {
    const community = await insertTestCommunity({ createdById: owner.id })
    const newSlug = `renamed-${crypto.randomUUID()}`
    await getCommunityByAnyCached(community.slug)
    await getCommunityByAnyCached(community.id)

    await updateCommunity(admin, community.id, { slug: newSlug, name: 'Renamed community' })

    await expect(getCommunityByAnyCached(community.slug)).resolves.toBeNull()
    await expect(getCommunityByAnyCached(newSlug)).resolves.toMatchObject({ id: community.id })
    await expect(getCommunityByAnyCached(community.id)).resolves.toMatchObject({
      slug: newSlug,
      name: 'Renamed community',
    })
  })

  it('stops resolving a deleted community by id and by slug', async () => {
    const community = await insertTestCommunity({ createdById: owner.id })
    await getCommunityByAnyCached(community.id)
    await getCommunityByAnyCached(community.slug)

    await deleteCommunity(admin, community.id)

    await expect(getCommunityByAnyCached(community.id)).resolves.toBeNull()
    await expect(getCommunityByAnyCached(community.slug)).resolves.toBeNull()
  })

  it('shows an owner rename immediately on every community the owner created', async () => {
    const renamedOwner = await createTestUser()
    const [first, second] = await Promise.all([
      insertTestCommunity({ createdById: renamedOwner.id }),
      insertTestCommunity({ createdById: renamedOwner.id }),
    ])
    await getCommunityByAnyCachedBatch([first.id, second.slug])
    const newUsername = `renamed${crypto.randomUUID().slice(0, 8)}`

    await updateUserFields(renamedOwner.id, { username: newUsername })

    const result = await getCommunityByAnyCachedBatch([first.id, second.slug])
    expect(result.map(found => found?.owner?.username)).toEqual([newUsername, newUsername])
  })

  it('drops the owner username immediately when the owner deletes their account', async () => {
    const deletedOwner = await createTestUser()
    const community = await insertTestCommunity({ createdById: deletedOwner.id })
    await expect(getCommunityByAnyCached(community.id)).resolves.toMatchObject({
      owner: { username: deletedOwner.username },
    })

    await deleteUserForTest(deletedOwner, deletedOwner)

    const found = await getCommunityByAnyCached(community.id)
    expect(found?.owner?.username ?? null).toBeNull()
  })
})

async function getCommunityByAnyCached(identifier: string) {
  const [community] = await getCommunityByAnyCachedBatch([identifier])
  return community ?? null
}
