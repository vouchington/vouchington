import { describe, it, expect } from 'vitest'
import {
  createRandomString,
  createTestUserDirect,
  insertTestBlueskyLinkedAccount,
  getTestBlueskyLinkAttachmentTime,
  softDeleteUser,
  suspendTestUser,
} from '@voucha/test-helpers'
import { connectBlueskyAccountToUser, getBlueskyLinkedAccountForUser } from './connect.mts'
import { v7 } from 'uuid'
import { ensureTestBlueskyLinkAuthorization } from '@voucha/test-helpers/entities/bluesky-link-authorizations'

function fakeDid(): string {
  return `did:plc:${createRandomString(24)}`
}

function fakeHandle(): string {
  return `user-${createRandomString(6)}.bsky.social`
}

// connectBlueskyAccountToUser only ever attaches user_id to a row claimBlueskyIdentity created.
async function seedLinkedAccountRow(
  did: string,
  linkingUserId: string,
  handle?: string,
): Promise<string> {
  const row = await insertTestBlueskyLinkedAccount({ userId: null, did, linkingUserId, handle })
  return row.link_authorization_id
}

describe('connectBlueskyAccountToUser', () => {
  it('attaches the linking user to the claimed row and keeps its handle', async () => {
    const user = await createTestUserDirect()
    const did = fakeDid()
    const handle = fakeHandle()
    const authorizationId = await seedLinkedAccountRow(did, user.id, handle)

    await connectBlueskyAccountToUser(user.id, did, {
      linkAuthorizationId: authorizationId,
    })

    const linked = await getBlueskyLinkedAccountForUser(user.id)
    expect(linked?.bluesky_did).toBe(did)
    expect(linked?.handle).toBe(handle)
  })

  it('throws 404 when the DID was never claimed', async () => {
    const user = await createTestUserDirect()
    const authorizationId = v7()
    await ensureTestBlueskyLinkAuthorization({ authorizationId, userId: user.id })

    await expect(
      connectBlueskyAccountToUser(user.id, fakeDid(), {
        linkAuthorizationId: authorizationId,
      }),
    ).rejects.toThrow(/complete the Bluesky sign-in step/)
  })

  it('is idempotent for the same user re-linking the same DID', async () => {
    const user = await createTestUserDirect()
    const did = fakeDid()
    const authorizationId = await seedLinkedAccountRow(did, user.id)

    await connectBlueskyAccountToUser(user.id, did, {
      linkAuthorizationId: authorizationId,
    })
    const attachedAt = await getTestBlueskyLinkAttachmentTime(authorizationId)
    expect(attachedAt).toBeTypeOf('string')
    await connectBlueskyAccountToUser(user.id, did, {
      linkAuthorizationId: authorizationId,
    })

    expect((await getBlueskyLinkedAccountForUser(user.id))?.bluesky_did).toBe(did)
    expect(await getTestBlueskyLinkAttachmentTime(authorizationId)).toBe(attachedAt)
  })

  it('rejects another user without admitting the original linking session', async () => {
    const owner = await createTestUserDirect()
    const other = await createTestUserDirect()
    const did = fakeDid()
    const authorizationId = await seedLinkedAccountRow(did, owner.id)
    await connectBlueskyAccountToUser(owner.id, did, {
      linkAuthorizationId: authorizationId,
    })

    await expect(
      connectBlueskyAccountToUser(other.id, did, {
        linkAuthorizationId: authorizationId,
      }),
    ).rejects.toMatchObject({ code: 'SESSION_RELOGIN_REQUIRED', status: 401 })
    expect((await getBlueskyLinkedAccountForUser(owner.id))?.bluesky_did).toBe(did)
  })

  it('rejects an older sign-in after a newer one claimed the same account', async () => {
    const user = await createTestUserDirect()
    const did = fakeDid()
    await seedLinkedAccountRow(did, user.id)
    const olderAuthorizationId = v7()
    await ensureTestBlueskyLinkAuthorization({
      authorizationId: olderAuthorizationId,
      userId: user.id,
    })

    await expect(
      connectBlueskyAccountToUser(user.id, did, { linkAuthorizationId: olderAuthorizationId }),
    ).rejects.toThrow(/claimed by another sign-in/)
    expect(await getBlueskyLinkedAccountForUser(user.id)).toBeNull()
  })

  it('throws 409 when the user already has a different Bluesky account linked', async () => {
    const user = await createTestUserDirect()
    const firstDid = fakeDid()
    const secondDid = fakeDid()
    const firstAuthorizationId = await seedLinkedAccountRow(firstDid, user.id)
    await connectBlueskyAccountToUser(user.id, firstDid, {
      linkAuthorizationId: firstAuthorizationId,
    })
    const secondAuthorizationId = await seedLinkedAccountRow(secondDid, user.id)

    await expect(
      connectBlueskyAccountToUser(user.id, secondDid, {
        linkAuthorizationId: secondAuthorizationId,
      }),
    ).rejects.toThrow(/already have a Bluesky account linked/)
  })
})

describe('getBlueskyLinkedAccountForUser', () => {
  it('returns null when the user has no linked account', async () => {
    const user = await createTestUserDirect()
    expect(await getBlueskyLinkedAccountForUser(user.id)).toBeNull()
  })

  it.each([
    ['deleted', softDeleteUser],
    ['suspended', suspendTestUser],
  ] as const)('does not expose an attached account for a %s user', async (_state, deactivate) => {
    const user = await createTestUserDirect()
    await insertTestBlueskyLinkedAccount({ userId: user.id })
    await deactivate(user.id)

    expect(await getBlueskyLinkedAccountForUser(user.id)).toBeNull()
  })
})
