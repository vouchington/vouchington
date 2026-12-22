import { beforeAll, describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  insertTestCard,
  createTestMembership,
  createTestUserWithAge,
  CONTRIBUTING_USER_AGE_MS,
} from '@voucha/test-helpers'
import { callRejectedMcpTool } from '@voucha/test-helpers/mcp-tool-contract'
import type { PrivateUser } from '@services/users/types'

describe('POST /api/v1/posts - structured_data validation errors', () => {
  let user: PrivateUser
  let cardTopicId: string

  beforeAll(async () => {
    user = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
    cardTopicId = await insertTestCard({ createdById: user.id })
  })

  const payload = (structured: Record<string, unknown>) => ({
    post_type: 'experience',
    title: 'Chase Sapphire Preferred approval',
    markdown: 'Got approved!',
    experience_template_key: 'credit_card',
    structured_data: {
      attempt: 'apply',
      application_date: '2026-03-15',
      currency: 'usd',
      topic_ids: [cardTopicId],
      result: 'approved',
      credit_score_range: '670-739',
      ...structured,
    },
  })

  it('names a missing required field with a coded 422', async () => {
    const request = createRequest()
    await request.authenticateAs(user)

    const response = await request
      .post('/api/v1/posts')
      .send(payload({ result: undefined }))
      .expect(422)

    expect(response.body).toMatchObject({
      code: 'STRUCTURED_DATA_FIELD_REQUIRED',
      field: 'result',
    })
  })

  it('names an invalid field with a coded 422', async () => {
    const request = createRequest()
    await request.authenticateAs(user)

    const response = await request
      .post('/api/v1/posts')
      .send(payload({ credit_score_range: '500-600' }))
      .expect(422)

    expect(response.body).toMatchObject({
      code: 'STRUCTURED_DATA_INVALID',
      field: 'credit_score_range',
    })
  })

  it.each(['application_date', 'attempt'])(
    'requires %s for a new templated report',
    async field => {
      const request = createRequest()
      await request.authenticateAs(user)
      const response = await request
        .post('/api/v1/posts')
        .send(payload({ [field]: undefined }))
        .expect(422)
      expect(response.body).toMatchObject({ code: 'STRUCTURED_DATA_FIELD_REQUIRED', field })
    },
  )

  it('surfaces the same coded, field-naming error over MCP', async () => {
    await createTestMembership({ user_id: user.id, plan: 'plus' })

    const mcp = await callRejectedMcpTool(
      { ...user, membership_plan: 'plus' },
      'create_post',
      { ...payload({ result: undefined }), idempotency_key: crypto.randomUUID() },
      ['posts:read', 'posts:write'],
    )

    expect(JSON.parse(mcp)).toMatchObject({
      error: { status: 422, code: 'STRUCTURED_DATA_FIELD_REQUIRED', field: 'result' },
    })
  })
})
