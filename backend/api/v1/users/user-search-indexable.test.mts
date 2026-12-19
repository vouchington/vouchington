import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestUser, safeUsername, suspendTestUser } from '@voucha/test-helpers'

describe('GET /api/v1/users/:idOrSlug is_search_indexable', () => {
  it('is true for an active user with a username', async () => {
    const user = await createTestUser({ username: safeUsername('seo-active') })
    const response = await createRequest().get(`/api/v1/users/${user.username}`).expect(200)

    expect(response.body.is_search_indexable).toBe(true)
  })

  it('is false for a suspended user, whose profile stays reachable', async () => {
    const user = await createTestUser({ username: safeUsername('seo-suspended') })
    await suspendTestUser(user.id)

    const response = await createRequest().get(`/api/v1/users/${user.username}`).expect(200)

    expect(response.body.is_search_indexable).toBe(false)
    expect(response.body.user.suspended_at).toBeUndefined()
  })

  it('is false for a user without a username', async () => {
    const user = await createTestUser({ noUsername: true })

    const response = await createRequest().get(`/api/v1/users/${user.id}`).expect(200)

    expect(response.body.is_search_indexable).toBe(false)
  })
})
