import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createRandomString, createTestUser, insertTestCommunity } from '@voucha/test-helpers'

describe('GET /api/v1/communities/:slug/news hashtag validation', () => {
  it.each([6, 11])('rejects %i hashtags before resolving them', async count => {
    const user = await createTestUser()
    const random = createRandomString(8)
    const community = await insertTestCommunity({
      createdById: user.id,
      slug: `news-hashtag-cap-${count}-${random}`,
      visibility: 'public',
    })
    const tags = Array.from({ length: count }, (_, index) => `#news-cap-${index}`).join(' ')

    const response = await createRequest()
      .get(`/api/v1/communities/${community.slug}/news`)
      .query({ q: tags })
      .expect(400)

    expect(response.body.message).toContain('Too many hashtag topic identifiers (max 5)')
  })
})
