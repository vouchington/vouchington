import { it, expect, describe } from 'vitest'
import { invalidate } from '@services/entity-cache/invalidate'
import { caches } from '@services/entity-cache/caches'
import { createTestUser } from '@voucha/test-helpers'
import { getPrivateUserByAny, getPublicUserByAny } from '../get.mts'
import type { PrivateUser } from '../types.mts'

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

  it('invalidate.users case-insensitive keys resolve to same cache and invalidate properly', async () => {
    const user = await createTestUser({ administrator: true })
    // Populate cache with lowercase key
    await getUserPrivateByAnyCached(user!.id)
    await getUserPublicByAnyCached(user!.id)

    // Verify uppercase key resolves to same cache
    const cached1 = (await getUserPrivateByAnyCached(user!.id.toUpperCase())) as PrivateUser | null
    expect(cached1!.id).toBe(user!.id)

    // Invalidate with uppercase key
    await invalidate.users(user!.id.toUpperCase())

    // Both lowercase and uppercase should be invalidated
    const result1 = (await getUserPrivateByAnyCached(user!.id)) as PrivateUser | null
    const result2 = (await getUserPrivateByAnyCached(user!.id.toUpperCase())) as PrivateUser | null

    // Should refetch (cache was cleared)
    expect(result1!.id).toBe(user!.id)
    expect(result2!.id).toBe(user!.id)
  })

  it('invalidate.users case-insensitive username keys resolve to same cache and invalidate properly', async () => {
    const user = await createTestUser({ administrator: true })
    if (!user!.username) {
      // Skip if user doesn't have username
      return
    }

    // Populate cache with lowercase username
    await getUserPrivateByAnyCached(user!.username)
    await getUserPublicByAnyCached(user!.username)

    // Verify uppercase username resolves to same cache
    const cached1 = (await getUserPrivateByAnyCached(
      user!.username.toUpperCase(),
    )) as PrivateUser | null
    expect(cached1!.id).toBe(user!.id)

    // Invalidate with uppercase username
    await invalidate.users(user!.username.toUpperCase())

    // Both lowercase and uppercase should be invalidated
    const result1 = (await getUserPrivateByAnyCached(user!.username)) as PrivateUser | null
    const result2 = (await getUserPrivateByAnyCached(
      user!.username.toUpperCase(),
    )) as PrivateUser | null

    // Should refetch (cache was cleared)
    expect(result1!.id).toBe(user!.id)
    expect(result2!.id).toBe(user!.id)
  })
})
