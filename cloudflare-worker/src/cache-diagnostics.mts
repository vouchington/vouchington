import type { Env } from './types.mts'
import { logger } from '@ts-shared/utils/logger'

interface CacheDiagnostic {
  requestId: string
  routeTarget: string
  methodClass: 'GET' | 'MUTATING'
  status: number
  cacheDisposition: string | null
}

export function logCacheDiagnostic(env: Env, diagnostic: CacheDiagnostic): void {
  if (env.ENVIRONMENT !== 'staging') return
  logger.info('Cloudflare Worker cache diagnostic', {
    event: 'cloudflare_worker_cache',
    request_id: diagnostic.requestId,
    route_target: diagnostic.routeTarget,
    method_class: diagnostic.methodClass,
    status: diagnostic.status,
    cache_disposition: diagnostic.cacheDisposition,
  })
}
