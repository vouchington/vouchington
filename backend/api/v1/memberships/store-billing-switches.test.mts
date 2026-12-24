import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createMembershipVerification } from '@services/memberships'
import { processMembershipVerification } from '@services/memberships/process-verification'
import { recoverGooglePlayAcknowledgements } from '../../../workers/memberships/processors/google-play.mts'
import { recoverMicrosoftStoreSources } from '../../../workers/memberships/processors/microsoft-store.mts'

describe('store billing switches at their default', () => {
  async function signIn() {
    const user = await createTestUser()
    const request = createRequest()
    await request.authenticateAs(user)
    return { user, request }
  }

  it.each(['apple_app_store', 'google_play', 'microsoft_store'])(
    'refuses a %s verification',
    async provider => {
      const { request } = await signIn()
      await request
        .post('/api/v1/membership-verifications')
        .send({ provider, idempotency_key: randomUUID(), evidence: { token: randomUUID() } })
        .expect(503)
    },
  )

  it('issues no Microsoft Store service tickets', async () => {
    const { request } = await signIn()
    await request.post('/api/v1/memberships/microsoft-store/service-tickets').expect(503)
  })

  it('leaves a verification it already holds pending for the switch to come on', async () => {
    const { user, request } = await signIn()
    const verification = await createMembershipVerification({
      userId: user.id,
      provider: 'google_play',
      purchaseIntentId: null,
      idempotencyKey: randomUUID(),
      evidence: { purchase_token: `token-${randomUUID()}` },
    })

    await processMembershipVerification(verification.id)

    const response = await request
      .get(`/api/v1/membership-verifications/${verification.id}`)
      .expect(200)
    expect(response.body.verification.status).toBe('pending')
  })

  it('runs no store recovery sweep', async () => {
    await expect(recoverGooglePlayAcknowledgements()).resolves.toBeUndefined()
    await expect(recoverMicrosoftStoreSources()).resolves.toBeUndefined()
  })
})
