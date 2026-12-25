import { describe, expect, it } from 'vitest'
import { v7 } from 'uuid'
import {
  createTestUserDirect,
  ensureTestBlueskyLinkAuthorization,
  getTestBlueskyLinkAuthorizationRow,
  getTestBlueskyLinkedAccountRow,
  insertTestBlueskyLinkedAccount,
} from '@voucha/test-helpers'
import { claimBlueskyIdentity } from './claim-identity.mts'
import { getBlueskyLinkAuthorizationForCallbackFromPrimary } from './link-authorization.mts'

async function startSignIn(userId: string) {
  const authorizationId = v7()
  await ensureTestBlueskyLinkAuthorization({ authorizationId, userId })
  return getBlueskyLinkAuthorizationForCallbackFromPrimary(authorizationId)
}

describe('claimBlueskyIdentity while an unfinished sign-in holds the account', () => {
  it('replaces an earlier sign-in of the same member', async () => {
    const user = await createTestUserDirect()
    const held = await insertTestBlueskyLinkedAccount({ userId: null, linkingUserId: user.id })
    const authorization = await startSignIn(user.id)

    await claimBlueskyIdentity(authorization, { did: held.bluesky_did, handle: null })

    expect(await getTestBlueskyLinkedAccountRow(held.bluesky_did)).toMatchObject({
      link_authorization_id: authorization.id,
      user_id: null,
    })
    expect(await getTestBlueskyLinkAuthorizationRow(held.link_authorization_id)).toMatchObject({
      status: 'rejected',
    })
  })

  it('replaces an expired sign-in of another member', async () => {
    const [other, user] = await Promise.all([createTestUserDirect(), createTestUserDirect()])
    const held = await insertTestBlueskyLinkedAccount({
      userId: null,
      linkingUserId: other.id,
      authorizationExpiresAt: new Date(Date.now() - 1000),
    })
    const authorization = await startSignIn(user.id)

    await claimBlueskyIdentity(authorization, { did: held.bluesky_did, handle: null })

    expect(await getTestBlueskyLinkedAccountRow(held.bluesky_did)).toMatchObject({
      link_authorization_id: authorization.id,
    })
    expect(await getTestBlueskyLinkAuthorizationRow(held.link_authorization_id)).toMatchObject({
      status: 'expired',
    })
  })

  it('leaves a live sign-in of another member alone', async () => {
    const [other, user] = await Promise.all([createTestUserDirect(), createTestUserDirect()])
    const held = await insertTestBlueskyLinkedAccount({ userId: null, linkingUserId: other.id })
    const authorization = await startSignIn(user.id)

    await expect(
      claimBlueskyIdentity(authorization, { did: held.bluesky_did, handle: null }),
    ).rejects.toMatchObject({ status: 409 })
    expect(await getTestBlueskyLinkedAccountRow(held.bluesky_did)).toMatchObject({
      link_authorization_id: held.link_authorization_id,
    })
  })
})
