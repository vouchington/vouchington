import { afterEach, describe, expect, it, vi } from 'vitest'
import { processMembershipJob } from './process-job.mts'

const fetchKeys = vi.hoisted(() => vi.fn<() => Promise<Response>>())

vi.mock(import('@modules/utils'), async importOriginal => ({
  ...(await importOriginal()),
  fetchWithTimeoutSimple: fetchKeys as never,
}))

describe('Google Play signing key refresh', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('runs with billing off and no push authentication in the worker', async () => {
    fetchKeys.mockResolvedValue(
      Response.json({ keys: [{ kid: 'synthetic-key', kty: 'RSA', n: 'n', e: 'AQAB' }] }),
    )
    // Only the API is given these; the webhook there still needs the keys this worker caches.
    vi.stubEnv('GOOGLE_PLAY_PUBSUB_AUDIENCE', '')
    vi.stubEnv('GOOGLE_PLAY_PUBSUB_SERVICE_ACCOUNT_EMAIL', '')

    await processMembershipJob({ name: 'refreshGooglePlayOidcTrust', data: {} } as never)

    expect(fetchKeys).toHaveBeenCalledOnce()
  })
})
