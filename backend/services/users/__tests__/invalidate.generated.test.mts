import { it, expect, describe } from 'vitest'
import { invalidate } from '@services/entity-cache/invalidate'
import { caches } from '@services/entity-cache/caches'
import { createTestUser, softDeleteUser } from '@voucha/test-helpers'
import { settleCacheFills } from '@voucha/test-helpers/settle-cache-fills'
import { getPrivateUserByAny, getPublicUserByAny } from '../get.mts'

const getUserPrivateByAnyCached = caches.users_private.cacheGetByAny(getPrivateUserByAny)
const getUserPublicByAnyCached = caches.users_public.cacheGetByAny(getPublicUserByAny)

describe('invalidate.generated (users)', () => {
  it('invalidate.users handles empty input', async () => {
    await expect(invalidate.users()).resolves.toBeUndefined()
  })

  it('invalidate.users handles non-existent user gracefully', async () => {
    const fakeId = '00000000-0000-0000-0000-000000000000'
    await expect(invalidate.users(fakeId)).resolves.toBeUndefined()
  })

  it('invalidate.users evicts the cached user when given an upper-case id', async () => {
    const user = await createTestUser()
    const key = user.id.toUpperCase()
    await settleCacheFills(() => getUserPrivateByAnyCached(user.id))
    await settleCacheFills(() => getUserPublicByAnyCached(user.id))

    // The helper writes past the cache, so both reads still return the stale user.
    await softDeleteUser(user.id)
    expect(await getUserPrivateByAnyCached(key)).toMatchObject({ id: user.id })
    expect(await getUserPublicByAnyCached(key)).toMatchObject({ id: user.id })

    await invalidate.users(key)

    expect(await getUserPrivateByAnyCached(user.id)).toBeNull()
    expect(await getUserPublicByAnyCached(user.id)).toBeNull()
  })

  it('invalidate.users evicts the cached user when given an upper-case username', async () => {
    const user = await createTestUser()
    const username = user.username!
    const key = username.toUpperCase()
    expect(key).not.toBe(username)
    await settleCacheFills(() => getUserPrivateByAnyCached(username))
    await settleCacheFills(() => getUserPublicByAnyCached(username))

    // The helper writes past the cache, so both reads still return the stale user.
    await softDeleteUser(user.id)
    expect(await getUserPrivateByAnyCached(key)).toMatchObject({ id: user.id })
    expect(await getUserPublicByAnyCached(key)).toMatchObject({ id: user.id })

    await invalidate.users(key)

    expect(await getUserPrivateByAnyCached(username)).toBeNull()
    expect(await getUserPublicByAnyCached(username)).toBeNull()
  })
})
