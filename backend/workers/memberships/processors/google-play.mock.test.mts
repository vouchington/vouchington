import { afterEach, describe, expect, it, vi } from 'vitest'
import { useStoreBilling } from '@voucha/test-helpers/store-billing'
import { refreshGooglePlayOidcTrust } from './google-play.mts'

const fetchKeys = vi.hoisted(() => vi.fn<() => Promise<Response>>())

vi.mock(import('@modules/utils'), async importOriginal => ({
  ...(await importOriginal()),
  fetchWithTimeoutSimple: fetchKeys as never,
}))

const signingKeys = () =>
  Response.json({ keys: [{ kid: 'synthetic-key', kty: 'RSA', n: 'n', e: 'AQAB' }] })

describe('Google Play signing key refresh while billing is off', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    fetchKeys.mockReset()
  })

  it('fetches nothing when no push authentication is configured', async () => {
    vi.stubEnv('GOOGLE_PLAY_PUBSUB_AUDIENCE', '')

    await refreshGooglePlayOidcTrust()

    expect(fetchKeys).not.toHaveBeenCalled()
  })

  it('keeps the webhook keys fresh when push authentication is configured', async () => {
    fetchKeys.mockResolvedValue(signingKeys())
    vi.stubEnv('GOOGLE_PLAY_PUBSUB_AUDIENCE', 'https://example.test/push')
    vi.stubEnv('GOOGLE_PLAY_PUBSUB_SERVICE_ACCOUNT_EMAIL', 'push@example.test')

    await refreshGooglePlayOidcTrust()

    expect(fetchKeys).toHaveBeenCalledOnce()
  })
})

describe('Google Play signing key refresh while billing is on', () => {
  useStoreBilling()
  afterEach(() => {
    vi.unstubAllEnvs()
    fetchKeys.mockReset()
  })

  it('refreshes without push authentication', async () => {
    fetchKeys.mockResolvedValue(signingKeys())
    vi.stubEnv('GOOGLE_PLAY_PUBSUB_AUDIENCE', '')

    await refreshGooglePlayOidcTrust()

    expect(fetchKeys).toHaveBeenCalledOnce()
  })
})
