import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'

const resolve = (operationId: string) =>
  `/api/v1/memberships/refund-operations/${operationId}/resolution`

describe('POST /api/v1/memberships/refund-operations/:operationId/resolution', () => {
  async function signIn(options: { administrator?: boolean } = {}) {
    const user = await createTestUser(options)
    const request = createRequest()
    await request.authenticateAs(user)
    return request
  }

  it('requires a signed-in administrator', async () => {
    await createRequest().post(resolve(randomUUID())).send({ reason: 'lost_dispute' }).expect(401)
    const member = await signIn()
    await member.post(resolve(randomUUID())).send({ reason: 'lost_dispute' }).expect(403)
  })

  it('accepts only a reason from the closed set', async () => {
    const administrator = await signIn({ administrator: true })
    await administrator.post(resolve(randomUUID())).send({ reason: 'other' }).expect(422)
  })

  it('answers 404 for an unknown operation', async () => {
    const administrator = await signIn({ administrator: true })
    const response = await administrator
      .post(resolve(randomUUID()))
      .send({ reason: 'lost_dispute' })
      .expect(404)
    expect(response.body).toBeDefined()
  })
})
