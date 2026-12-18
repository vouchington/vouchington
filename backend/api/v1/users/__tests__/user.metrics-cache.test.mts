import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestPost, createTestUser } from '@voucha/test-helpers'
import type { PrivateUser } from '@services/users/types'

async function getMetrics(viewer: PrivateUser | null, profile: PrivateUser) {
  const request = createRequest()
  if (viewer) await request.authenticateAs(viewer)
  const response = await request.get(`/api/v1/users/${profile.username}`).expect(200)
  return response.body.user_metrics as {
    count: { discussions: number }
    private_count?: Record<string, number>
  }
}

describe('GET /api/v1/users/:idOrSlug profile metrics audiences', () => {
  it("serves the owner's cached view while other signed-in viewers read live", async () => {
    const [owner, stranger, admin] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser({ administrator: true }),
    ])
    expect((await getMetrics(owner, owner)).count.discussions).toBe(0)

    // A raw insert reaches no writer, so only a live read can see it.
    await createTestPost({ user: owner, post_type: 'discussion' })

    expect((await getMetrics(owner, owner)).count.discussions).toBe(0)
    expect((await getMetrics(stranger, owner)).count.discussions).toBe(1)
    expect((await getMetrics(admin, owner)).count.discussions).toBe(1)
  })

  it('returns private counts to the owner and never to an anonymous viewer', async () => {
    const owner = await createTestUser()

    expect((await getMetrics(owner, owner)).private_count?.posts_saved).toBe(0)
    expect((await getMetrics(null, owner)).private_count).toBeUndefined()
  })
})
