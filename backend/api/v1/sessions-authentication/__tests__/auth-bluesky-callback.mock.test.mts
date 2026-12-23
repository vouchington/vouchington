import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createRandomString,
  createTestUser,
  ensureTestBlueskyLinkAuthorization,
  getTestBlueskyLinkedAccountRow,
  suspendTestUser,
  unsuspendTestUser,
} from '@voucha/test-helpers'
import type { NodeOAuthClient, NodeSavedState } from '@modules/bluesky-oauth'
import { v7 } from 'uuid'

const completeBlueskyCallbackMock = vi.hoisted(() => vi.fn<VitestLooseMock>())
const createBlueskyOAuthClientMock = vi.hoisted(() => vi.fn<VitestLooseMock>())
vi.mock<typeof import('@modules/bluesky-oauth')>(
  import('@modules/bluesky-oauth'),
  async importOriginal => ({
    ...(await importOriginal()),
    completeBlueskyCallback: completeBlueskyCallbackMock,
    createBlueskyOAuthClient: createBlueskyOAuthClientMock,
  }),
)
createBlueskyOAuthClientMock.mockReturnValue({} as NodeOAuthClient)

const { BlueskyStateStore, getBlueskyLinkedAccountForUser } =
  await import('@services/bluesky-accounts')

describe('GET /api/v1/auth/bluesky/callback', () => {
  beforeEach(() => completeBlueskyCallbackMock.mockReset())

  it('links the authenticated user after a successful callback', async () => {
    const request = createRequest()
    const user = await createTestUser()
    const did = fakeDid()
    const handle = `verified-${createRandomString(6)}.bsky.social`
    const flowId = v7()
    const stateKey = v7()
    await request.authenticateAs(user)
    await ensureTestBlueskyLinkAuthorization({
      authorizationId: flowId,
      userId: user.id,
      initiatingSessionId: request.sid,
    })
    const appState = JSON.stringify({ authorizationId: flowId })
    await new BlueskyStateStore().set(stateKey, fakeState(appState))
    completeBlueskyCallbackMock.mockResolvedValueOnce({ did, handle, state: appState })

    const response = await request
      .get(`/api/v1/auth/bluesky/callback?code=abc&state=${stateKey}`)
      .expect(302)

    expect(new URL(response.headers.location).searchParams.get('bluesky')).toBe('linked')
    expect(await getBlueskyLinkedAccountForUser(user.id)).toMatchObject({
      bluesky_did: did,
      handle,
    })
  })

  it('claims nothing when suspension wins after the provider answers', async () => {
    const request = createRequest()
    const user = await createTestUser()
    const did = fakeDid()
    const flowId = v7()
    const stateKey = v7()
    await request.authenticateAs(user)
    await ensureTestBlueskyLinkAuthorization({
      authorizationId: flowId,
      userId: user.id,
      initiatingSessionId: request.sid,
    })
    const appState = JSON.stringify({ authorizationId: flowId })
    await new BlueskyStateStore().set(stateKey, fakeState(appState))
    completeBlueskyCallbackMock.mockImplementationOnce(async () => {
      await suspendTestUser(user.id)
      return { did, handle: null, state: appState }
    })

    try {
      const response = await request
        .get(`/api/v1/auth/bluesky/callback?code=abc&state=${stateKey}`)
        .expect(302)

      expect(new URL(response.headers.location).searchParams.get('bluesky_error')).toBe(
        'account_suspended',
      )
      expect(await getTestBlueskyLinkedAccountRow(did)).toBeNull()
    } finally {
      await unsuspendTestUser(user.id)
    }
  })

  it('rejects a suspended user before provider completion', async () => {
    const request = createRequest()
    const user = await createTestUser()
    await request.authenticateAs(user)
    await suspendTestUser(user.id)
    try {
      const response = await request
        .get('/api/v1/auth/bluesky/callback?code=abc&state=missing')
        .expect(302)
      expect(new URL(response.headers.location).searchParams.get('bluesky_error')).toBe(
        'account_suspended',
      )
      expect(completeBlueskyCallbackMock).not.toHaveBeenCalled()
    } finally {
      await unsuspendTestUser(user.id)
    }
  })
})

function fakeDid(): string {
  return `did:plc:${createRandomString(24)}`
}

function fakeState(appState: string): NodeSavedState {
  return {
    iss: 'https://bsky.social',
    authMethod: 'none',
    verifier: 'verifier',
    appState,
    dpopJwk: { kty: 'EC', crv: 'P-256', x: 'x', y: 'y', d: 'd' },
  } as unknown as NodeSavedState
}
