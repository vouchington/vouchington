import { afterEach, describe, expect, it, vi } from 'vitest'

import { logCacheDiagnostic } from './cache-diagnostics.mts'
import { logger } from '@ts-shared/utils/logger'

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
    const info = vi.spyOn(logger, 'info').mockReturnValue(undefined)
    logCacheDiagnostic({ ENVIRONMENT: 'staging' }, diagnostic)
    expect(info).toHaveBeenCalledWith('Cloudflare Worker cache diagnostic', {
      event: 'cloudflare_worker_cache',
      request_id: 'request-id',
      route_target: 'web',
      method_class: 'GET',
      status: 200,
      cache_disposition: 'DISPATCHED',
    })
  })

  it.each([undefined, 'production'])('is silent when ENVIRONMENT is %s', environment => {
    const info = vi.spyOn(logger, 'info').mockReturnValue(undefined)
    logCacheDiagnostic({ ENVIRONMENT: environment }, diagnostic)
    expect(info).not.toHaveBeenCalled()
  })
})
