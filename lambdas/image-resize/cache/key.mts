import { CACHE_VERSION, type OutputFormat } from '../config.mts'

interface CacheKeyParams {
  key: string
  width: number
  quality: number
  format: OutputFormat
}

export function buildCacheKey(params: CacheKeyParams): string {
  const { key, width, quality, format } = params

  return `${key}--w${width}-q${quality}-f${format}-v${CACHE_VERSION}`
}
