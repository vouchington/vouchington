import { describe, expect, it, vi } from 'vitest'
import { completeBlueskyCallback } from './callback.mts'
import type { NodeOAuthClient, OAuthSession } from '@atproto/oauth-client-node'

const DID = 'did:plc:test'

describe('completeBlueskyCallback', () => {
  it('classifies an aborted SDK callback as a Bluesky provider timeout with its cause', async () => {
    const controller = new AbortController()
    controller.abort()
    const err = controller.signal.reason
    const callback = vi.fn<(typeof NodeOAuthClient.prototype)['callback']>()
    callback.mockRejectedValue(err)
    const client = { callback } as Pick<NodeOAuthClient, 'callback'> as NodeOAuthClient

    const failure = await completeBlueskyCallback(
      async () => client,
      new URLSearchParams({ code: 'aborted' }),
    ).catch((err_: unknown) => err_)
    expect(failure).toMatchObject({
      status: 502,
      message: 'Bluesky OAuth provider request timed out',
      cause: err,
    })
    expect(failure).toBeInstanceOf(Error)
    expect((failure as Error).cause).toBe(err)
  })

  it('preserves a non-timeout SDK failure without changing its identity', async () => {
    const err = new Error('Bluesky authorization code exchange failed')
    const callback = vi.fn<(typeof NodeOAuthClient.prototype)['callback']>()
    callback.mockRejectedValue(err)
    const client = { callback } as Pick<NodeOAuthClient, 'callback'> as NodeOAuthClient

    await expect(
      completeBlueskyCallback(async () => client, new URLSearchParams({ code: 'failed' })),
    ).rejects.toBe(err)
  })

  it('returns the verified identity and signs out, keeping no session', async () => {
    const { client, callback, resolve, signOut } = fakeClient({ handle: 'alice.example' })
    const getClient = vi.fn<(signal: AbortSignal) => Promise<NodeOAuthClient>>(async () => client)
    const params = new URLSearchParams({ code: 'code' })

    await expect(completeBlueskyCallback(getClient, params)).resolves.toEqual({
      did: DID,
      handle: 'alice.example',
      state: 'state',
    })
    expect(getClient).toHaveBeenCalledWith(expect.any(AbortSignal))
    expect(callback).toHaveBeenCalledWith(params)
    expect(resolve).toHaveBeenCalledWith(DID, expect.objectContaining({ noCache: true }))
    expect(signOut).toHaveBeenCalledOnce()
  })

  it('returns no handle when the account has none that resolves back to it', async () => {
    const { client } = fakeClient({ handle: 'handle.invalid' })

    await expect(
      completeBlueskyCallback(async () => client, new URLSearchParams({ code: 'code' })),
    ).resolves.toEqual({ did: DID, handle: null, state: 'state' })
  })

  it('signs out when the identity cannot be resolved', async () => {
    const { client, resolve, signOut } = fakeClient({ handle: 'alice.example' })
    const err = new Error('DID document unavailable')
    resolve.mockRejectedValueOnce(err)

    await expect(
      completeBlueskyCallback(async () => client, new URLSearchParams({ code: 'code' })),
    ).rejects.toBe(err)
    expect(signOut).toHaveBeenCalledOnce()
  })
})

function fakeClient({ handle }: { handle: string }) {
  const signOut = vi.fn<OAuthSession['signOut']>(async () => {})
  const session = { did: DID, signOut } as unknown as OAuthSession
  const callback = vi.fn<(typeof NodeOAuthClient.prototype)['callback']>(async () => ({
    session,
    state: 'state',
  }))
  const resolve = vi.fn<NodeOAuthClient['identityResolver']['resolve']>(
    async () =>
      ({ did: DID, handle }) as unknown as Awaited<
        ReturnType<NodeOAuthClient['identityResolver']['resolve']>
      >,
  )
  const client = { callback, identityResolver: { resolve } } as unknown as NodeOAuthClient
  return { client, callback, resolve, signOut }
}
