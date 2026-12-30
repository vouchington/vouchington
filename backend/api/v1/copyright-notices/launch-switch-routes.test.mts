import { describe, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestUser } from '@voucha/test-helpers'
import { useCopyrightIntakeEnvironment } from '@voucha/test-helpers/services/copyright-notices/intake-environment'

const id = () => crypto.randomUUID()
const eu = (noticeId: string) => `/api/v1/copyright-eu-notices/${noticeId}`

describe('copyright launch switches at their default', () => {
  useCopyrightIntakeEnvironment()

  async function signIn() {
    const administrator = await createTestUser({ administrator: true })
    const request = createRequest()
    await request.authenticateAs(administrator)
    return request
  }

  it('answers 404 for every route that opens an EU complaint or settlement filing', async () => {
    const request = await signIn()
    const noticeId = id()
    await request
      .post(`${eu(noticeId)}/redress-requests`)
      .send({ explanation: 'x' })
      .expect(404)
    await request
      .post(`${eu(noticeId)}/supervised-complaints`)
      .send({})
      .expect(404)
    await request
      .post(`${eu(noticeId)}/dispute-settlements`)
      .send({})
      .expect(404)
  })

  it('answers 404 for follow-through routes when nothing was filed', async () => {
    const request = await signIn()
    const noticeId = id()
    await request
      .post(`${eu(noticeId)}/redress-requests/${id()}/decisions`)
      .send({ staff_disposition: 'maintain', rationale: 'Reviewed.' })
      .expect(404)
    await request
      .post(`${eu(noticeId)}/dispute-settlements/${id()}/outcomes`)
      .send({ result: 'withdrawn', decided_at: new Date().toISOString() })
      .expect(404)
    await request
      .post(`${eu(noticeId)}/dispute-settlements/${id()}/implementations`)
      .send({ implemented_at: new Date().toISOString() })
      .expect(404)
    await request
      .post(`/api/v1/copyright-notices/${noticeId}/supervised-complaints/${id()}/resolutions`)
      .expect(404)
  })

  it('answers 404 for the trusted-flagger registry', async () => {
    const request = await signIn()
    const path = '/api/v1/copyright-trusted-flaggers'
    await request.get(path).expect(404)
    await request.post(path).send({}).expect(404)
    await request.get(`${path}/${id()}`).expect(404)
    await request.post(`${path}/${id()}/status-changes`).send({}).expect(404)
  })

  it('answers 404 for an unknown staydown match even when perceptual matching is off', async () => {
    const request = await signIn()
    await request
      .post(`/api/v1/copyright-notices/${id()}/staydown-matches/${id()}/reviews`)
      .expect(404)
  })
})
