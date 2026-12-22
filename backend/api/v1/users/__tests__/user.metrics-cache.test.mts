import { updateUserFields } from '@services/users/update-fields'
import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestPost, createTestUser, followUser } from '@voucha/test-helpers'
import type { PrivateUser } from '@services/users/types'

async function getMetrics(viewer: PrivateUser | null, profile: PrivateUser) {
  const request = createRequest()
  if (viewer) await request.authenticateAs(viewer)
  const response = await request.get(`/api/v1/users/${profile.username}`).expect(200)
  return response.body.user_metrics as {
    counts_are_minimum: boolean
    count: { discussions: number; users_followers: number }
    private_count?: Record<string, number>
  }
}

describe('GET /api/v1/users/:idOrSlug profile metrics audiences', () => {
  it('shares the public count across audiences', async () => {
    const [owner, stranger, admin] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser({ administrator: true }),
    ])
    expect((await getMetrics(owner, owner)).count.discussions).toBe(0)

    // A raw insert reaches no writer, so only a live read can see it.
    await createTestPost({ user: owner, post_type: 'discussion' })

    expect((await getMetrics(owner, owner)).count.discussions).toBe(0)
    expect((await getMetrics(stranger, owner)).count.discussions).toBe(0)
    expect((await getMetrics(admin, owner)).count.discussions).toBe(0)
  })

  it('masks a followers-only total on the same cached profile', async () => {
    const [owner, follower, stranger] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser(),
    ])
    await followUser(follower, owner)
    await updateUserFields(owner.id, { followers_visibility: 'followers' })
    expect(await getMetrics(stranger, owner)).toMatchObject({
      counts_are_minimum: true,
      count: { users_followers: 0 },
    })
    expect((await getMetrics(follower, owner)).count.users_followers).toBe(1)
    expect((await getMetrics(owner, owner)).count.users_followers).toBe(1)
    expect(await getMetrics(null, owner)).toMatchObject({
      counts_are_minimum: false,
      count: { users_followers: 0 },
    })
  })

  it('returns private counts to the owner and never to an anonymous viewer', async () => {
    const owner = await createTestUser()

    expect((await getMetrics(owner, owner)).private_count?.posts_saved).toBe(0)
    expect((await getMetrics(null, owner)).private_count).toBeUndefined()
  })
})
