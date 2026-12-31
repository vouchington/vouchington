import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestUser, createTestPost } from '@voucha/test-helpers'
import { sharePostWithFollowers } from '@services/follower-distributions'
import './index.mts'

describe('profile RSS discovery', () => {
  it.each(['everyone', 'users', 'followers', 'mutual_followers', 'nobody'])(
    'serves only public shares for %s even with an owner session',
    async audience => {
      const owner = await createTestUser()
      const request = createRequest()
      await request.authenticateAs(owner)
      await request
        .patch(`/api/v1/users/${owner.id}`)
        .send({ shares_visibility: audience })
        .expect(200)
      const response = await request
        .get(`/rss/users/${owner.id}/shared`)
        .expect(audience === 'everyone' ? 200 : 404)
      expect(response.headers['cache-control']).toContain('no-store')
    },
  )

  it('withdraws a public feed as soon as the owner restricts it', async () => {
    const [owner, author] = await Promise.all([createTestUser(), createTestUser()])
    const post = await createTestPost({ user: author, privacy: 'public' })
    const share = await sharePostWithFollowers(owner, post.id)
    const path = `/rss/users/${owner.id}/shared`
    const feed = await createRequest().get(path).expect(200)
    expect(feed.text).toContain(share.distribution_id)
    const mine = createRequest()
    await mine.authenticateAs(owner)
    await mine
      .patch(`/api/v1/users/${owner.id}`)
      .send({ shares_visibility: 'followers' })
      .expect(200)
    await createRequest().get(path).expect(404)
  })
})
