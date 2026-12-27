import { beforeAll, describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestUser } from '@voucha/test-helpers'
import type { PrivateUser } from '@services/users/types'
import { createTestApiKey } from '@voucha/test-helpers/api-keys'

describe('POST /api/v1/my/api-keys - request contract validation', () => {
  let user: PrivateUser

  beforeAll(async () => {
    user = await createTestUser()
  })

  it('returns 422 for a non-object JSON body before running label/permission checks', async () => {
    const request = createRequest()
    await request.authenticateAs(user)
    await request
      .post('/api/v1/my/api-keys')
      .set('Content-Type', 'application/json')
      .send('null')
      .expect(422)
  })

  it('returns 401 (not 422) for a malformed body when unauthenticated', async () => {
    const request = createRequest()
    const response = await request
      .post('/api/v1/my/api-keys')
      .set('Content-Type', 'application/json')
      .send('null')
      .expect(401)
    expect(response.text).not.toMatch(/invalid/i)
  })

  it('returns 401 (not 422) for a malformed body from a Bearer API-key holder', async () => {
    const { rawKey } = await createTestApiKey(user.id, 'rss', 'Bearer Probe Key', ['rss:read'])
    const request = createRequest()
    const response = await request
      .post('/api/v1/my/api-keys')
      .set('Content-Type', 'application/json')
      .set('Authorization', `Bearer ${rawKey}`)
      .send('null')
      .expect(401)
    expect(response.text).not.toMatch(/invalid/i)
  })
})
