import { beforeAll, describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { CONTRIBUTING_USER_AGE_MS, createTestUserWithAge } from '@voucha/test-helpers'

describe('topic recommendation website records', () => {
  const PUBLIC_KEYS = ['__entity_type', 'hostname', 'id', 'topic_id']
  const suffix = crypto.randomUUID().slice(0, 8)
  const hostname = `recommended-${suffix}.example.com`
  const member = createRequest()
  let postId: string

  beforeAll(async () => {
    const author = createRequest()
    await author.authenticateAs(await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS))
    await member.authenticateAs(await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS))
    const created = await author
      .post('/api/v1/posts')
      .send({
        post_type: 'topic_recommendation',
        title: 'Recommended website record',
        markdown: 'A suggestion with a website.',
        topic_title: `Website record ${suffix}`,
        topic_slug: `website-record-${suffix}`,
        topic_hostname: hostname,
        topic_hostnames: [hostname],
      })
      .expect(201)
    postId = created.body.post.id
  })

  it('embeds only the public website fields in the post list', async () => {
    const response = await member
      .get(`/api/v1/posts?post_types=topic_recommendation&q=${suffix}`)
      .expect(200)
    const { topic_recommendation: recommendation } = response.body.posts[postId]
    expect(recommendation.hostname.hostname).toBe(hostname)
    expect(Object.keys(recommendation.hostname).toSorted()).toEqual(PUBLIC_KEYS)
    expect(
      recommendation.hostnames.map((record: object) => Object.keys(record).toSorted()),
    ).toEqual([PUBLIC_KEYS])
  })

  it('embeds only the public website fields in the single post', async () => {
    const response = await member.get(`/api/v1/posts/${postId}`).expect(200)
    const { topic_recommendation: recommendation } = response.body.post
    expect(recommendation.hostname.hostname).toBe(hostname)
    expect(Object.keys(recommendation.hostname).toSorted()).toEqual(PUBLIC_KEYS)
    expect(
      recommendation.hostnames.map((record: object) => Object.keys(record).toSorted()),
    ).toEqual([PUBLIC_KEYS])
  })
})
