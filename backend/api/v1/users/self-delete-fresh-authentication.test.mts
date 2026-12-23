import { describe, expect, it } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestAccountChangeProof } from '@voucha/test-helpers/account-change'
import { expireTestAccountChangeProof } from '@voucha/test-helpers/re-authentication'
import { setPrimaryEmailForUser } from '@voucha/test-helpers/entities/email-addresses'
import { suspendUserForTest } from '@voucha/test-helpers/entities/suspend-user-for-test'
import { createEmailAddressLoginToken } from '@services/users/authentication'
import { getPrivateUserByIdOrSlug } from '@services/users'
import { ACCOUNT_SUSPENDED, MFA_REAUTH_REQUIRED } from '@modules/on-error/error-codes'

async function signedInMember() {
  const member = await createTestUser()
  const request = createRequest()
  await request.authenticateAs(member)
  const proof = () => createTestAccountChangeProof(member.id, request)
  const remove = (re_auth_token?: string) =>
    request.delete(`/api/v1/users/${member.id}`).send(re_auth_token ? { re_auth_token } : undefined)
  const exists = async () => (await getPrivateUserByIdOrSlug(member.id)) !== null
  return { member, request, proof, remove, exists }
}

describe('fresh authentication for self-service account deletion', () => {
  it('refuses to delete the account from a session alone', async () => {
    const { remove, exists } = await signedInMember()

    const response = await remove().expect(403)

    expect(response.body.code).toBe(MFA_REAUTH_REQUIRED)
    expect(await exists()).toBe(true)
  })

  it('refuses a proof confirmed in another session', async () => {
    const { member, remove, exists } = await signedInMember()
    const other = createRequest()
    await other.authenticateAs(member)

    const response = await remove(await createTestAccountChangeProof(member.id, other)).expect(403)

    expect(response.body.code).toBe(MFA_REAUTH_REQUIRED)
    expect(await exists()).toBe(true)
  })

  it('refuses a proof already spent on another change', async () => {
    const { request, proof, remove, exists } = await signedInMember()
    const token = await proof()
    await request
      .post('/api/v1/my/api-keys')
      .send({ label: 'Reader', type: 'rss', permissions: ['rss:read'], re_auth_token: token })
      .expect(201)

    const response = await remove(token).expect(403)

    expect(response.body.code).toBe(MFA_REAUTH_REQUIRED)
    expect(await exists()).toBe(true)
  })

  it('refuses an expired proof', async () => {
    const { request, proof, remove, exists } = await signedInMember()
    const token = await proof()
    await expireTestAccountChangeProof(request.sid)

    const response = await remove(token).expect(403)

    expect(response.body.code).toBe(MFA_REAUTH_REQUIRED)
    expect(await exists()).toBe(true)
  })

  it('deletes the account once the member confirms', async () => {
    const { proof, remove, exists } = await signedInMember()

    const response = await remove(await proof()).expect(202)

    expect(response.body.logout).toBe(true)
    expect(await exists()).toBe(false)
  })

  it('lets a suspended member confirm by email and delete the account', async () => {
    const { member, request, remove, exists } = await signedInMember()
    const emailAddress = `tests+self-delete-${member.id}@voucha.ai`
    await setPrimaryEmailForUser(member.id, emailAddress)
    await suspendUserForTest(member.id)

    await request.post('/api/v1/auth/mfa/re-auth/email/tokens').expect(200)
    const { token: code } = await createEmailAddressLoginToken(emailAddress, {
      purpose: 're_auth',
      currentUserId: member.id,
      session: request,
    })
    const confirmation = await request
      .post('/api/v1/auth/mfa/re-auth/email/verification')
      .send({ code })
      .expect(200)

    await remove(confirmation.body.re_auth_token).expect(202)
    expect(await exists()).toBe(false)
  })

  it('gives a suspended member no other use for their confirmation', async () => {
    const { member, request } = await signedInMember()
    const token = await createTestAccountChangeProof(member.id, request)
    await suspendUserForTest(member.id)

    const response = await request
      .post('/api/v1/my/api-keys')
      .send({ label: 'Reader', type: 'rss', permissions: ['rss:read'], re_auth_token: token })
      .expect(403)

    expect(response.body.code).toBe(ACCOUNT_SUSPENDED)
  })
})
