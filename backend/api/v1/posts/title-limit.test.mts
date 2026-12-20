import { describe, expect, it } from 'vitest'
import { createTestPost, createTestUser } from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'

describe('post title limit', () => {
  it('rejects overlong post titles on creation', async () => {
    const user = await createTestUser({ administrator: true })
    const request = createRequest()
    await request.authenticateAs(user)
    const response = await request
      .post('/api/v1/posts')
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ title: `${'a '.repeat(127)}ab`, markdown: 'Body' })
      .expect(422)
    expect(response.body).toMatchObject({ code: 'POST_TITLE_TOO_LONG' })
  })

  it('rejects overlong post titles on edit', async () => {
    const user = await createTestUser({ administrator: true })
    const post = await createTestPost({ user })
    const request = createRequest()
    await request.authenticateAs(user)
    const response = await request
      .patch(`/api/v1/posts/${post.id}`)
      .send({ title: 'a'.repeat(256) })
      .expect(422)
    expect(response.body).toMatchObject({ code: 'POST_TITLE_TOO_LONG' })
  })

  it('creates a post with a 255-character title starting with a long word', async () => {
    const user = await createTestUser({ administrator: true })
    const request = createRequest()
    await request.authenticateAs(user)
    const title = `${'a'.repeat(249)} test😀`
    const response = await request
      .post('/api/v1/posts')
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ title, markdown: 'Body' })
      .expect(201)
    expect(response.body).toMatchObject({ post: { title } })
  })
})
