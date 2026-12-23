import { TRANSFORMED_SIDELOAD_CACHE_PREFIX } from '@ts-shared/url-signing'
import { buildCacheKey, sha256 } from './cache/index.mts'
import { negotiateFormat } from './transform/index.mts'
import type { EnvironmentConfig, SideloadConfig } from './config.mts'
import type { parseRouterRequest } from './request/index.mts'

export function normalizeS3Request(
  request: Extract<ReturnType<typeof parseRouterRequest>, { type: 's3' }>,
  config: EnvironmentConfig,
) {
  const format = negotiateFormat(request.acceptHeader, request.format)
  const width = snapToConfigured(config.widths, request.width)
  const quality = snapToConfigured(config.qualities, request.quality)
  const cacheKey = buildCacheKey({
    key: request.key,
    width,
    quality,
    format,
  })

  return { cacheKey, format, quality, width }
}

export function normalizeSideloadRequest(
  request: Extract<ReturnType<typeof parseRouterRequest>, { type: 'sideload' }>,
  config: SideloadConfig,
) {
  const format = negotiateFormat(request.acceptHeader, request.format)
  const width = snapToConfigured(config.widths, request.width)
  const quality = snapToConfigured(config.qualities, request.quality)
  const cacheKey = buildCacheKey({
    key: `${TRANSFORMED_SIDELOAD_CACHE_PREFIX}${sha256(request.url)}`,
    width,
    quality,
    format,
  })

  return { cacheKey, format, quality, width }
}

/** Every distinct result is a stored render, so width and quality only take configured values. */
function snapToConfigured(configured: number[], requested: number): number {
  const allowed = configured.filter(value => value <= requested)
  return allowed.length === 0 ? Math.min(...configured) : Math.max(...allowed)
}
