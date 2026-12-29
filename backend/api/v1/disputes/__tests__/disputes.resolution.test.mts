import { deliverReviewDisputeForTest } from '@voucha/test-helpers/dispute-delivery'
import { readStaffActionHistory } from '@voucha/test-helpers/staff-action-history'
import { describe, it, expect, beforeAll } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import type { PrivateUser } from '@services/users/types'
import { createTestUser } from '@voucha/test-helpers'
import {
  makeDisputeFixture,
  expectEnrichedStaffContext,
} from '@voucha/test-helpers/dispute-resolution'
describe('POST /api/v1/disputes/:id/resolution', () => {
  let staffUser: PrivateUser
  let regularUser: PrivateUser

  beforeAll(async () => {
    staffUser = await createTestUser({ administrator: true })
    regularUser = await createTestUser()
  })

  it('returns 403 for non-staff', async () => {
    const request = createRequest()
    await request.authenticateAs(regularUser)
    await request
      .post(`/api/v1/disputes/${crypto.randomUUID()}/resolution`)
      .set('Content-Type', 'application/json')
      .send({ action: 'dismiss' })
      .expect(403)
  })

  it('returns 422 for invalid action', async () => {
    const request = createRequest()
    await request.authenticateAs(staffUser)
    const { dispute } = await makeDisputeFixture(staffUser.id)
    await request
      .post(`/api/v1/disputes/${dispute.id}/resolution`)
      .set('Content-Type', 'application/json')
      .send({ action: 'invalid_action' })
      .expect(422)
  })

  it.each(['dismiss', 'remove', 'annotate'])('rejects %s before delivery', async action => {
    const { dispute } = await makeDisputeFixture(staffUser.id)
    const request = createRequest()
    await request.authenticateAs(staffUser)
    await request
      .post(`/api/v1/disputes/${dispute.id}/resolution`)
      .set('Content-Type', 'application/json')
      .send({ action })
      .expect(422)
    const history = (await readStaffActionHistory(staffUser.id)).filter(
      row => row.review_dispute_id === dispute.id,
    )
    expect(history).toEqual([])
  })

  it('dismiss action resolves the dispute', async () => {
    const { dispute } = await makeDisputeFixture(staffUser.id)
    await deliverReviewDisputeForTest(staffUser.id, dispute.id)
    const request = createRequest()
    await request.authenticateAs(staffUser)
    const response = await request
      .post(`/api/v1/disputes/${dispute.id}/resolution`)
      .set('Content-Type', 'application/json')
      .send({ action: 'dismiss' })
      .expect(200)

    expect(response.body.dispute.status).toBe('dismissed')
    expect(response.body.dispute.resolution_action).toBe('dismiss')
    expectEnrichedStaffContext(response.body.dispute)
    await request
      .post(`/api/v1/disputes/${dispute.id}/resolution`)
      .set('Content-Type', 'application/json')
      .send({ action: 'dismiss' })
      .expect(404)
  })

  it('remove action resolves the dispute', async () => {
    const { dispute } = await makeDisputeFixture(staffUser.id)
    await deliverReviewDisputeForTest(staffUser.id, dispute.id)
    const request = createRequest()
    await request.authenticateAs(staffUser)
    const response = await request
      .post(`/api/v1/disputes/${dispute.id}/resolution`)
      .set('Content-Type', 'application/json')
      .send({ action: 'remove' })
      .expect(200)

    expect(response.body.dispute.status).toBe('resolved')
    expect(response.body.dispute.resolution_action).toBe('remove')
    expectEnrichedStaffContext(response.body.dispute)
  })

  it('annotate action resolves the dispute with an annotation', async () => {
    const { dispute } = await makeDisputeFixture(staffUser.id)
    await deliverReviewDisputeForTest(staffUser.id, dispute.id)
    const request = createRequest()
    await request.authenticateAs(staffUser)
    const response = await request
      .post(`/api/v1/disputes/${dispute.id}/resolution`)
      .set('Content-Type', 'application/json')
      .send({ action: 'annotate' })
      .expect(200)

    expect(response.body.dispute.status).toBe('resolved')
    expect(response.body.dispute.resolution_action).toBe('annotate')
    expectEnrichedStaffContext(response.body.dispute)
  })

  it('returns 415 without Content-Type json', async () => {
    const request = createRequest()
    await request.authenticateAs(staffUser)
    const { dispute } = await makeDisputeFixture(staffUser.id)
    await request
      .post(`/api/v1/disputes/${dispute.id}/resolution`)
      .set('Content-Type', 'text/plain')
      .send('invalid')
      .expect(415)
  })
})
