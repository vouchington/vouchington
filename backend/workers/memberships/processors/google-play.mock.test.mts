import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { reserveGoogleOidcTrustSnapshot } from '@voucha/test-helpers/google-oidc-trust-reservation'
import type { TestPostgresAdvisoryLock } from '@voucha/test-helpers/postgres-advisory-lock'
import { processMembershipJob } from './process-job.mts'

const fetchKeys = vi.hoisted(() => vi.fn<() => Promise<Response>>())

vi.mock(import('@modules/utils'), async importOriginal => ({
  ...(await importOriginal()),
  fetchWithTimeoutSimple: fetchKeys as never,
}))

describe('Google Play signing key refresh', () => {
  let trustLock: TestPostgresAdvisoryLock | undefined
  beforeAll(async () => {
    trustLock = await reserveGoogleOidcTrustSnapshot()
  })
  afterEach(() => vi.unstubAllEnvs())
  afterAll(async () => {
    await trustLock?.release()
  })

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
