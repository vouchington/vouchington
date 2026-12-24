import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createRandomString,
  createTestUser,
  insertTestRssFeed,
  insertTestTopic,
} from '@voucha/test-helpers'

async function seedFeed() {
  const admin = await createTestUser({ administrator: true })
  const suffix = createRandomString(8)
  const topicId = await insertTestTopic({
    name: `Search Cache Topic ${suffix}`,
    slug: `search-cache-topic-${suffix}`,
    createdById: admin.id,
  })
  const feedId = await insertTestRssFeed({ topicId, title: `Before ${suffix}` })
  const adminRequest = createRequest()
  await adminRequest.authenticateAs(admin)
  const anonymousRequest = createRequest()
  const titles = async (request: ReturnType<typeof createRequest>) => {
    const { body } = await request.get(`/api/v1/rss-feeds?topic=${topicId}`).expect(200)
    return (body.results as Array<{ title: string }>).map(feed => feed.title)
  }
  return { adminRequest, anonymousRequest, feedId, suffix, titles }
}

describe('GET /api/v1/rss-feeds after a feed is edited', () => {
  it('shows the saved title to the editor and to a signed-out reader with a cached search', async () => {
    const { adminRequest, anonymousRequest, feedId, suffix, titles } = await seedFeed()
    expect(await titles(anonymousRequest)).toEqual([`Before ${suffix}`])
    expect(await titles(adminRequest)).toEqual([`Before ${suffix}`])

    await adminRequest
      .patch(`/api/v1/rss-feeds/${feedId}`)
      .send({ title: `After ${suffix}` })
      .expect(200)

    expect(await titles(adminRequest)).toEqual([`After ${suffix}`])
    expect(await titles(anonymousRequest)).toEqual([`After ${suffix}`])
  })
})
