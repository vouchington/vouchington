import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestUser } from '@voucha/test-helpers'

describe('GET /api/v1/users/:idOrSlug cache tag', () => {
  it('names the user by id, so deleting the account purges a profile cached by username', async () => {
    const user = await createTestUser()

    const response = await createRequest().get(`/api/v1/users/${user.username}`).expect(200)

    expect(response.headers['cache-control']).toBe('public')
    expect(response.headers['cache-tag']).toBe(`user:${user.id}`)
  })
})
