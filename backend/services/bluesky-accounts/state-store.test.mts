import { describe, it, expect } from 'vitest'
import { readAuthenticationChallenge } from '@services/authentication-challenges'
import type { NodeSavedState } from '@modules/bluesky-oauth'
import { BlueskyStateStore } from './state-store.mts'

function fakeState(overrides: Partial<NodeSavedState> = {}): NodeSavedState {
  return {
    iss: 'https://bsky.social',
    authMethod: 'none',
    verifier: 'a-pkce-verifier',
    appState: JSON.stringify({ userId: crypto.randomUUID(), handle: 'alice.bsky.social' }),
    dpopJwk: { kty: 'EC', crv: 'P-256', x: 'x-coord', y: 'y-coord', d: 'private-d' },
    ...overrides,
  } as unknown as NodeSavedState
}

describe('BlueskyStateStore', () => {
  it('get returns undefined for a key that was never set', async () => {
    const store = new BlueskyStateStore()
    expect(await store.get(crypto.randomUUID())).toBeUndefined()
  })

  it('round-trips a value through set/get', async () => {
    const store = new BlueskyStateStore()
    const key = crypto.randomUUID()
    const value = fakeState()

    await store.set(key, value)

    expect(await store.get(key)).toEqual(value)
  })

  it('del removes the value', async () => {
    const store = new BlueskyStateStore()
    const key = crypto.randomUUID()

    await store.set(key, fakeState())
    await store.del(key)

    expect(await store.get(key)).toBeUndefined()
  })

  it('stores the DPoP private key encrypted', async () => {
    const store = new BlueskyStateStore()
    const key = crypto.randomUUID()

    await store.set(key, fakeState())

    const stored = await readAuthenticationChallenge(`bluesky-oauth-state:${key}`)
    expect(stored).toMatch(/^v1:/)
    expect(stored).not.toContain('private-d')
  })
})
