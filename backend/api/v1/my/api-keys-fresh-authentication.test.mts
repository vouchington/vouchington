import { describe, expect, it } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { captureTestAccountSecurityEmail } from '@voucha/test-helpers/account-security-email'
import { setPrimaryEmailForUser } from '@voucha/test-helpers/entities/email-addresses'
import { createTestAccountChangeProof } from '@voucha/test-helpers/account-change'
import { MFA_REAUTH_REQUIRED } from '@modules/on-error/error-codes'

async function signedInOwner() {
  const owner = await createTestUser()
  const request = createRequest()
  await request.authenticateAs(owner)
  const proof = () => createTestAccountChangeProof(owner.id, request)
  const create = (re_auth_token?: string) =>
    request
      .post('/api/v1/my/api-keys')
      .send({ label: 'Reader', type: 'rss', permissions: ['rss:read'], re_auth_token })
  const list = async () => (await request.get('/api/v1/my/api-keys').expect(200)).body.results
  return { owner, request, proof, create, list }
}

describe('fresh authentication for API key issuance', () => {
  it('refuses to create a key from a session alone', async () => {
    const { create, list } = await signedInOwner()

    const response = await create().expect(403)

    expect(response.body.code).toBe(MFA_REAUTH_REQUIRED)
    expect(await list()).toEqual([])
  })

  it('creates one key per confirmation', async () => {
    const { create, proof, list } = await signedInOwner()
    const token = await proof()

    await create(token).expect(201)
    const replay = await create(token).expect(403)

    expect(replay.body.code).toBe(MFA_REAUTH_REQUIRED)
    expect(await list()).toHaveLength(1)
  })

  it('refuses to rotate a key from a session alone and leaves it unchanged', async () => {
    const { request, create, proof, list } = await signedInOwner()
    const created = await create(await proof()).expect(201)

    const response = await request
      .post(`/api/v1/my/api-keys/${created.body.api_key.id}/rotate`)
      .send({})
      .expect(403)

    expect(response.body.code).toBe(MFA_REAUTH_REQUIRED)
    expect(await list()).toMatchObject([{ replaced_by_api_key_id: null }])
  })

  it('revokes a key from a session alone', async () => {
    const { request, create, proof } = await signedInOwner()
    const created = await create(await proof()).expect(201)

    await request.delete(`/api/v1/my/api-keys/${created.body.api_key.id}`).expect(204)
  })

  it.each(['created', 'rotated'] as const)('emails the member when a key is %s', async event => {
    const { owner, request, create, proof } = await signedInOwner()
    const email_address = `tests+api-keys-${owner.id}@voucha.ai`
    await setPrimaryEmailForUser(owner.id, email_address)
    // Created before the capture starts, so its own email cannot stand in for the rotation's.
    const existing = event === 'rotated' ? await create(await proof()).expect(201) : undefined
    const issue = async () =>
      existing
        ? request
            .post(`/api/v1/my/api-keys/${existing.body.api_key.id}/rotate`)
            .send({ re_auth_token: await proof() })
            .expect(201)
        : create(await proof()).expect(201)

    let rawKey = ''
    const job = await captureTestAccountSecurityEmail(email_address, async () => {
      rawKey = (await issue()).body.raw_key
    })

    expect(job.data).toMatchObject({ variables: { apiKeyEvent: event } })
    expect(rawKey).not.toBe('')
    expect(JSON.stringify(job.data)).not.toContain(rawKey)
  })
})
