import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createTestPost, createTestUser } from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { postContentLimitsConfig } from '@services/post-content-limits'

const LIMIT = 1_000
const tooLong = { code: 'POST_MARKDOWN_TOO_LONG', limit: LIMIT }

describe('post text limit', () => {
  let restore: () => void
  beforeEach(async () => {
    await postContentLimitsConfig.waitForInitialization()
    restore = overrideDynamicConfigFieldsForTest(postContentLimitsConfig, {
      post_markdown_max_length: LIMIT,
    })
  })
  afterEach(() => restore())

  async function signIn() {
    const user = await createTestUser({ administrator: true })
    const request = createRequest()
    await request.authenticateAs(user)
    return { user, request }
  }

  it('rejects a new post over the configured limit and names the limit', async () => {
    const { request } = await signIn()
    const response = await request
      .post('/api/v1/posts')
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ title: 'Long', markdown: 'a'.repeat(LIMIT + 1) })
      .expect(422)
    expect(response.body).toMatchObject(tooLong)
  })

  it('counts an emoji as one character', async () => {
    const { request } = await signIn()
    const markdown = '😀'.repeat(LIMIT)
    const response = await request
      .post('/api/v1/posts')
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ title: 'At the limit', markdown })
      .expect(201)
    expect(response.body).toMatchObject({ post: { markdown } })
  })

  it('rejects a comment over the configured limit', async () => {
    const { user, request } = await signIn()
    const post = await createTestPost({ user })
    const response = await request
      .post('/api/v1/posts')
      .set('Idempotency-Key', crypto.randomUUID())
      .send({
        post_type: 'comment',
        parent_post_id: post.id,
        root_post_id: post.id,
        markdown: 'a'.repeat(LIMIT + 1),
      })
      .expect(422)
    expect(response.body).toMatchObject(tooLong)
  })

  it('keeps a longer saved post editable until its text changes', async () => {
    const { user, request } = await signIn()
    const markdown = 'a'.repeat(LIMIT + 1)
    const post = await createTestPost({ user, markdown })

    const renamed = await request
      .patch(`/api/v1/posts/${post.id}`)
      .send({ title: 'New title', markdown })
      .expect(200)
    expect(renamed.body).toMatchObject({ post: { title: 'New title', markdown } })

    const response = await request
      .patch(`/api/v1/posts/${post.id}`)
      .send({ markdown: `${markdown}a` })
      .expect(422)
    expect(response.body).toMatchObject(tooLong)
  })
})
