import { describe, it, expect, vi } from 'vitest'
import { withTestEntityListenerCompletion } from '@voucha/test-helpers/entity-listener-transition'
import { withPrivateIdentityCacheFill } from '@voucha/test-helpers/private-identity-cache'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestAccountChangeProof } from '@voucha/test-helpers/account-change'
import {
  createRandomString,
  createTestUser,
  getTestBlueskyLinkedAccountRow,
  insertTestBlueskyLinkedAccount,
} from '@voucha/test-helpers'
import type { NodeOAuthClient } from '@modules/bluesky-oauth'

const beginBlueskyAuthorizationMock = vi.hoisted(() => vi.fn<VitestLooseMock>())
const completeBlueskyCallbackMock = vi.hoisted(() => vi.fn<VitestLooseMock>())
// SDK client metadata requires HTTPS and rejects localhost test origins.
// Mock only the @modules/bluesky-oauth provider boundary (see backend/AGENTS.md).
const createBlueskyOAuthClientMock = vi.hoisted(() => vi.fn<VitestLooseMock>())
vi.mock<typeof import('@modules/bluesky-oauth')>(
  import('@modules/bluesky-oauth'),
  async importOriginal => ({
    ...(await importOriginal()),
    beginBlueskyAuthorization: beginBlueskyAuthorizationMock,
    completeBlueskyCallback: completeBlueskyCallbackMock,
    createBlueskyOAuthClient: createBlueskyOAuthClientMock,
  }),
)
// The client is memoized; configure one stable fake for this file.
createBlueskyOAuthClientMock.mockReturnValue({} as NodeOAuthClient)

const { connectBlueskyAccountToUser } = await import('@services/bluesky-accounts')
const { getBlueskyLinkedAccountForUser } = await import('@services/bluesky-accounts')

function fakeDid(): string {
  return `did:plc:${createRandomString(24)}`
}

function fakeHandle(): string {
  return `user-${createRandomString(6)}.bsky.social`
}

// Callback route cases live in auth-bluesky-callback.mock.test.mts.

describe('DELETE /api/v1/auth/bluesky/link', () => {
  it('returns 401 when unauthenticated', async () => {
    const request = createRequest()
    const response = await request.delete('/api/v1/auth/bluesky/link').expect(401)
    expect(response.body.message).toContain('Unauthorized')
  })

  it('requires fresh account confirmation when DELETE has no body', async () => {
    const request = createRequest()
    const user = await createTestUser()
    await request.authenticateAs(user)

    const response = await request.delete('/api/v1/auth/bluesky/link').expect(403)
    expect(response.body.code).toBe('MFA_REAUTH_REQUIRED')
  })

  it('returns 404 when no account is linked', async () => {
    const request = createRequest()
    const user = await createTestUser()
    await request.authenticateAs(user)

    await request
      .delete('/api/v1/auth/bluesky/link')
      .send({ re_auth_token: await createTestAccountChangeProof(user.id, request) })
      .expect(404)
  })

  it('removes the link immediately', async () => {
    const request = createRequest()
    const user = await createTestUser()
    await request.authenticateAs(user)
    const did = fakeDid()
    const linked = await insertTestBlueskyLinkedAccount({
      userId: null,
      did,
      linkingUserId: user.id,
      initiatingSessionId: request.sid,
    })
    await connectBlueskyAccountToUser(user.id, did, {
      linkAuthorizationId: linked.link_authorization_id,
    })

    await request
      .delete('/api/v1/auth/bluesky/link')
      .send({ re_auth_token: await createTestAccountChangeProof(user.id, request) })
      .expect(204)
    expect(await getTestBlueskyLinkedAccountRow(did)).toBeNull()
    expect(await getBlueskyLinkedAccountForUser(user.id)).toBeNull()
  })
})

describe('bluesky_account on GET /api/v1/my/identity', () => {
  it('reflects the linked account before the user update is queued', async () => {
    const request = createRequest()
    const user = await createTestUser()
    await request.authenticateAs(user)

    const readIdentity = () => request.get('/api/v1/my/identity').expect(200)
    const before = await withPrivateIdentityCacheFill(user.id, readIdentity)
    expect(before.body.identity.bluesky_account).toBeNull()

    const did = fakeDid()
    const handle = fakeHandle()
    const linked = await insertTestBlueskyLinkedAccount({
      userId: null,
      did,
      handle,
      linkingUserId: user.id,
      initiatingSessionId: request.sid,
    })
    const admissionStarted = Promise.withResolvers<void>()
    const releaseAdmission = Promise.withResolvers<void>()
    const completion = withTestEntityListenerCompletion(
      'processUserUpdated',
      user.id,
      () =>
        connectBlueskyAccountToUser(user.id, did, {
          linkAuthorizationId: linked.link_authorization_id,
        }),
      {
        beforeAdd: () => {
          admissionStarted.resolve()
          return releaseAdmission.promise
        },
        release: () => releaseAdmission.resolve(),
      },
    )
    try {
      expect(
        await Promise.race([
          admissionStarted.promise.then(() => true),
          completion.then(() => false),
        ]),
      ).toBe(true)
      const beforeEnqueue = await readIdentity()
      expect(beforeEnqueue.body.identity.bluesky_account).toEqual({ did, handle })
    } finally {
      releaseAdmission.resolve()
    }
    await completion

    const after = await request.get('/api/v1/my/identity').expect(200)
    expect(after.body.identity.bluesky_account).toEqual({ did, handle })
  })

  it('clears back to null after disconnecting', async () => {
    const request = createRequest()
    const user = await createTestUser()
    await request.authenticateAs(user)
    const did = fakeDid()
    const account = await insertTestBlueskyLinkedAccount({
      userId: null,
      did,
      linkingUserId: user.id,
      initiatingSessionId: request.sid,
    })
    await withTestEntityListenerCompletion('processUserUpdated', user.id, () =>
      connectBlueskyAccountToUser(user.id, did, {
        linkAuthorizationId: account.link_authorization_id,
      }),
    )
    const linked = await request.get('/api/v1/my/identity').expect(200)
    expect(linked.body.identity.bluesky_account).not.toBeNull()

    await withTestEntityListenerCompletion('processUserUpdated', user.id, async () =>
      request
        .delete('/api/v1/auth/bluesky/link')
        .send({ re_auth_token: await createTestAccountChangeProof(user.id, request) })
        .expect(204),
    )

    const after = await request.get('/api/v1/my/identity').expect(200)
    expect(after.body.identity.bluesky_account).toBeNull()
  })
})
