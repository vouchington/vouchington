import { afterEach, describe, expect, it, vi } from 'vitest'

import { logCacheDiagnostic } from './cache-diagnostics.mts'

const diagnostic = {
  requestId: 'request-id',
  routeTarget: 'web',
  methodClass: 'GET' as const,
  status: 200,
  cacheDisposition: 'DISPATCHED',
}

describe('logCacheDiagnostic', () => {
  afterEach(() => vi.restoreAllMocks())

  it('logs only bounded routing and cache fields in staging', () => {
    const info = vi.spyOn(console, 'info').mockReturnValue(undefined)
    logCacheDiagnostic({ ENVIRONMENT: 'staging' }, diagnostic)
    expect(info).toHaveBeenCalledWith('cloudflare_worker_cache', diagnostic)
  })

  it.each([undefined, 'production'])('is silent when ENVIRONMENT is %s', environment => {
    const info = vi.spyOn(console, 'info').mockReturnValue(undefined)
    logCacheDiagnostic({ ENVIRONMENT: environment }, diagnostic)
    expect(info).not.toHaveBeenCalled()
  })
})
