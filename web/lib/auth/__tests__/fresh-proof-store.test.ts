import { describe, expect, it, vi } from 'vitest'
import { createFreshProofStore } from '../fresh-proof-store'

const proof = '0198a6f0-0000-7000-8000-000000000001'

function json(status: number, body: unknown = {}) {
  return new Response(JSON.stringify(body), { status })
}

function setup() {
  let clock = 1_000
  const store = createFreshProofStore(() => clock)
  const base = vi.fn<typeof fetch>()
  return { store, base, observed: store.observe(base), advance: (ms: number) => (clock += ms) }
}

const send = (observed: typeof fetch, token = proof) =>
  observed('/api/v1/auth/passkeys', {
    method: 'POST',
    body: JSON.stringify({ re_auth_token: token }),
  })

describe('fresh proof store', () => {
  it('keeps an unused proof when the action fails before any request is sent', () => {
    const { store } = setup()
    store.remember(proof, 300)
    expect(store.take()).toBe(proof)
    expect(store.take()).toBe(proof)
  })

  it('clears the proof after a request carrying it succeeds', async () => {
    const { store, base, observed } = setup()
    base.mockResolvedValue(json(200))
    store.remember(proof, 300)
    await send(observed)
    expect(store.take()).toBeNull()
  })

  it('keeps the proof after a failure that left it unused and clears it on a proof error', async () => {
    const { store, base, observed } = setup()
    store.remember(proof, 300)
    base.mockResolvedValueOnce(json(422, { code: 'VALIDATION_FAILED' }))
    await send(observed)
    expect(store.take()).toBe(proof)

    base.mockResolvedValueOnce(json(403, { code: 'MFA_REAUTH_REQUIRED' }))
    await send(observed)
    expect(store.take()).toBeNull()
  })

  it('clears the proof when a Bluesky link fails after spending it', async () => {
    const { store, base, observed } = setup()
    store.remember(proof, 300)
    base.mockResolvedValueOnce(json(422, { message: 'Handle not found' }))
    await observed('/api/v1/auth/bluesky/link', {
      method: 'POST',
      body: JSON.stringify({ re_auth_token: proof }),
    })
    expect(store.take()).toBeNull()
  })

  it('clears the proof when the outcome of the request is unknown', async () => {
    const { store, base, observed } = setup()
    store.remember(proof, 300)
    base.mockRejectedValueOnce(new TypeError('network'))
    await expect(send(observed)).rejects.toThrow('network')
    expect(store.take()).toBeNull()
  })

  it('expires the proof after the server-reported lifetime', () => {
    const { store, advance } = setup()
    store.remember(proof, 300)
    advance(299_999)
    expect(store.take()).toBe(proof)
    advance(1)
    expect(store.take()).toBeNull()
  })

  it('never lends one proof to two concurrent requests', async () => {
    const { store, base, observed } = setup()
    const first = Promise.withResolvers<Response>()
    base.mockReturnValueOnce(first.promise)
    store.remember(proof, 300)
    const pending = send(observed)
    expect(store.take()).toBeNull()
    await expect(send(observed)).rejects.toThrow('only one change at a time')
    expect(base).toHaveBeenCalledTimes(1)
    first.resolve(json(200))
    await pending
    expect(store.take()).toBeNull()
  })

  it('ignores requests that do not carry the held proof', async () => {
    const { store, base, observed } = setup()
    base.mockResolvedValue(json(200))
    store.remember(proof, 300)
    await send(observed, 'another-token')
    expect(store.take()).toBe(proof)
  })
})
