import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  createRandomString,
  createTestUserDirect,
  ensureTestBlueskyLinkAuthorization,
  getTestBlueskyLinkAuthorizationRow,
  getTestBlueskyLinkedAccountRow,
  holdTestUserSuspensionTransaction,
  insertTestBlueskyLinkedAccount,
  observeTestBlueskyCallbackAuthorizationReadPool,
} from '@voucha/test-helpers'
import { unlinkTestBlueskyAccount } from '@voucha/test-helpers/bluesky-native-completion-fixtures'
import type { NodeOAuthClient, NodeSavedState } from '@modules/bluesky-oauth'

const completeBlueskyCallbackMock = vi.hoisted(() => vi.fn<VitestLooseMock>())
// createBlueskyOAuthClient constructs a real @atproto/oauth-client-node NodeOAuthClient, which
// validates its client-metadata shape (client_id/redirect_uris) against the resolved site origin
// at construction time. That validation requires a real https origin (see client-metadata.mts) —
// local/CI worktrees resolve to a localhost origin, which the SDK correctly rejects. This is the
// @modules/bluesky-oauth SDK boundary (see backend/AGENTS.md § Provider-wide SDK boundaries), so
// it's mocked here rather than exercised for real; the OAuth I/O it would perform is separately
// mocked below via beginBlueskyAuthorization/completeBlueskyCallback.
const createBlueskyOAuthClientMock = vi.hoisted(() => vi.fn<VitestLooseMock>())
vi.mock<typeof import('@modules/bluesky-oauth')>(
  import('@modules/bluesky-oauth'),
  async importOriginal => ({
    ...(await importOriginal()),
    completeBlueskyCallback: completeBlueskyCallbackMock,
    createBlueskyOAuthClient: createBlueskyOAuthClientMock,
  }),
)
// getBlueskyOAuthClient() memoizes its result for the lifetime of the module, so this mock is
// invoked at most once across the whole file — configure a stable fake up front rather than in
// each test's beforeEach.
createBlueskyOAuthClientMock.mockReturnValue({} as NodeOAuthClient)

import { completeBlueskyAccountLink } from './link-service.mts'
import { getBlueskyLinkedAccountForUser } from './connect.mts'
import { peekBlueskyLinkAuthorization } from './link.mts'
import { BlueskyStateStore } from './state-store.mts'
import { v7 } from 'uuid'

function fakeDid(): string {
  return `did:plc:${createRandomString(24)}`
}

function fakeHandle(): string {
  return `user-${createRandomString(6)}.bsky.social`
}

describe('completeBlueskyAccountLink', () => {
  beforeEach(() => {
    completeBlueskyCallbackMock.mockReset()
  })

  it.each(['web', 'native'] as const)(
    'classifies %s callback app state through the primary pool',
    async callbackMode => {
      const user = await createTestUserDirect()
      const flowId = v7()
      const stateKey = v7()
      await ensureTestBlueskyLinkAuthorization({
        authorizationId: flowId,
        userId: user.id,
        callbackMode,
      })
      await new BlueskyStateStore().set(stateKey, {
        iss: 'https://bsky.social',
        authMethod: 'none',
        verifier: 'verifier',
        appState: JSON.stringify({ authorizationId: flowId }),
        dpopJwk: { kty: 'EC', crv: 'P-256', x: 'x', y: 'y', d: 'd' },
      } as unknown as NodeSavedState)
      const observed = await observeTestBlueskyCallbackAuthorizationReadPool(() =>
        peekBlueskyLinkAuthorization(new URLSearchParams({ state: stateKey })),
      )

      expect(observed.result).toMatchObject({
        id: flowId,
        user_id: user.id,
        callback_mode: callbackMode,
      })
      expect(observed.pools).toEqual(['write'])
    },
  )

  it('links the account that signed in under its verified handle', async () => {
    const user = await createTestUserDirect()
    const did = fakeDid()
    const flowId = v7()
    const verifiedHandle = fakeHandle()
    await ensureTestBlueskyLinkAuthorization({
      authorizationId: flowId,
      userId: user.id,
    })
    completeBlueskyCallbackMock.mockResolvedValueOnce({
      did,
      handle: verifiedHandle,
      state: JSON.stringify({ authorizationId: flowId }),
    })

    await expect(
      completeBlueskyAccountLink(new URLSearchParams({ code: 'abc' }), user.id, flowId),
    ).resolves.toEqual({ did })
    expect(await getBlueskyLinkedAccountForUser(user.id)).toMatchObject({
      bluesky_did: did,
      handle: verifiedHandle,
    })

    // A repeated callback succeeds without asking Bluesky again.
    await expect(
      completeBlueskyAccountLink(new URLSearchParams({ code: 'abc' }), user.id, flowId),
    ).resolves.toEqual({ did })
    expect(completeBlueskyCallbackMock).toHaveBeenCalledOnce()
  })

  it('links without a handle when Bluesky cannot verify one', async () => {
    const user = await createTestUserDirect()
    const did = fakeDid()
    const flowId = v7()
    await ensureTestBlueskyLinkAuthorization({ authorizationId: flowId, userId: user.id })
    completeBlueskyCallbackMock.mockResolvedValueOnce({
      did,
      handle: null,
      state: JSON.stringify({ authorizationId: flowId }),
    })

    await completeBlueskyAccountLink(new URLSearchParams({ code: 'abc' }), user.id, flowId)

    expect(await getBlueskyLinkedAccountForUser(user.id)).toMatchObject({
      bluesky_did: did,
      handle: null,
    })
  })

  it('links the same account again right after it is unlinked', async () => {
    const user = await createTestUserDirect()
    const linked = await insertTestBlueskyLinkedAccount({ userId: user.id })
    await unlinkTestBlueskyAccount(user.id)
    const flowId = v7()
    await ensureTestBlueskyLinkAuthorization({ authorizationId: flowId, userId: user.id })
    completeBlueskyCallbackMock.mockResolvedValueOnce({
      did: linked.bluesky_did,
      handle: null,
      state: JSON.stringify({ authorizationId: flowId }),
    })

    await completeBlueskyAccountLink(new URLSearchParams({ code: 'abc' }), user.id, flowId)

    expect(await getBlueskyLinkedAccountForUser(user.id)).toMatchObject({
      bluesky_did: linked.bluesky_did,
      link_authorization_id: flowId,
    })
  })

  it('refuses a Bluesky account that another user has linked', async () => {
    const owner = await createTestUserDirect()
    const user = await createTestUserDirect()
    const linked = await insertTestBlueskyLinkedAccount({ userId: owner.id })
    const flowId = v7()
    await ensureTestBlueskyLinkAuthorization({ authorizationId: flowId, userId: user.id })
    completeBlueskyCallbackMock.mockResolvedValueOnce({
      did: linked.bluesky_did,
      handle: linked.handle,
      state: JSON.stringify({ authorizationId: flowId }),
    })

    await expect(
      completeBlueskyAccountLink(new URLSearchParams({ code: 'abc' }), user.id, flowId),
    ).rejects.toMatchObject({ status: 409 })
    expect(await getTestBlueskyLinkedAccountRow(linked.bluesky_did)).toMatchObject({
      user_id: owner.id,
    })
    expect(await getTestBlueskyLinkAuthorizationRow(flowId)).toMatchObject({ status: 'rejected' })
  })

  it('throws 400 when the callback returns no state', async () => {
    const user = await createTestUserDirect()
    const flowId = v7()
    await ensureTestBlueskyLinkAuthorization({ authorizationId: flowId, userId: user.id })
    completeBlueskyCallbackMock.mockResolvedValueOnce({
      did: fakeDid(),
      handle: null,
      state: null,
    })

    await expect(
      completeBlueskyAccountLink(new URLSearchParams({ code: 'abc' }), user.id, flowId),
    ).rejects.toThrow(/Missing Bluesky OAuth state/)
  })

  it('throws 400 when the callback state is not valid JSON', async () => {
    const user = await createTestUserDirect()
    const flowId = v7()
    await ensureTestBlueskyLinkAuthorization({ authorizationId: flowId, userId: user.id })
    completeBlueskyCallbackMock.mockResolvedValueOnce({
      did: fakeDid(),
      handle: null,
      state: 'not-json',
    })

    await expect(
      completeBlueskyAccountLink(new URLSearchParams({ code: 'abc' }), user.id, flowId),
    ).rejects.toThrow(/Invalid Bluesky OAuth state/)
  })

  // Codex review round 2, fix #7: the authorization URL from beginBlueskyAccountLink is portable —
  // an attacker can start their own flow and send the URL to a victim. If the callback trusted the
  // authorization's user_id alone, the victim's Bluesky DID would land on the attacker's account.
  // The caller (the callback route) must pass the id of whoever is actually completing the request,
  // and this must reject when it disagrees with the user_id of the authorization named by the app
  // state, before ever touching connectBlueskyAccountToUser.
  it("throws 403 when the completing session's user does not match the authorization's user", async () => {
    const originator = await createTestUserDirect()
    const attacker = await createTestUserDirect()
    const did = fakeDid()
    const flowId = v7()
    await insertTestBlueskyLinkedAccount({
      userId: null,
      did,
      linkingUserId: originator.id,
      authorizationId: flowId,
    })
    completeBlueskyCallbackMock.mockResolvedValueOnce({
      did,
      handle: null,
      state: JSON.stringify({ authorizationId: flowId }),
    })

    await expect(
      completeBlueskyAccountLink(new URLSearchParams({ code: 'abc' }), attacker.id, flowId),
    ).rejects.toThrow(/different Vouchington session/)

    expect(await getBlueskyLinkedAccountForUser(originator.id)).toBeNull()
    expect(await getBlueskyLinkedAccountForUser(attacker.id)).toBeNull()
  })

  it('rejects native callback state from the web completion path when state peek is unavailable', async () => {
    const user = await createTestUserDirect()
    const flowId = v7()
    await ensureTestBlueskyLinkAuthorization({
      authorizationId: flowId,
      userId: user.id,
      callbackMode: 'native',
    })
    completeBlueskyCallbackMock.mockResolvedValueOnce({
      did: fakeDid(),
      handle: null,
      state: JSON.stringify({ authorizationId: flowId }),
    })

    await expect(
      completeBlueskyAccountLink(new URLSearchParams({ code: 'abc' }), user.id, flowId),
    ).rejects.toMatchObject({ status: 400 })
  })

  it('rejects and removes an exact pending web account when suspension wins attachment', async () => {
    const admin = await createTestUserDirect({ administrator: true })
    const user = await createTestUserDirect()
    const did = fakeDid()
    const flowId = v7()
    await insertTestBlueskyLinkedAccount({
      userId: null,
      did,
      linkingUserId: user.id,
      authorizationId: flowId,
      handle: null,
    })
    completeBlueskyCallbackMock.mockResolvedValueOnce({
      did,
      handle: null,
      state: JSON.stringify({ authorizationId: flowId }),
    })
    const suspension = await holdTestUserSuspensionTransaction(user.id, admin.id)
    const completion = completeBlueskyAccountLink(
      new URLSearchParams({ code: 'abc' }),
      user.id,
      flowId,
    )
    const completionRejection = completion.catch((err: unknown) => err)

    suspension.release()
    await suspension.completed
    await expect(completionRejection).resolves.toMatchObject({ status: 403 })
    expect(await getTestBlueskyLinkedAccountRow(did)).toBeNull()
  })
})
