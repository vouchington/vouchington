import '@data-stores/valkey-core/app-integration'
import { detachedBackgroundWork } from '@modules/utils/detached-background-work'
import { ValkeyCache as BaseValkeyCache, multiCacheGetByAnyBatch } from 'valkyries/cache'
import type { ValkeyCacheOptions } from 'valkyries'

// Report misses at the read boundary so normal loaders and cache fills still run.
let coldRequest: symbol | undefined
export function getColdRequest() {
  return coldRequest
}
export const setTestCacheReadBypass =
  process.env.NODE_ENV === 'test'
    ? (enabled: boolean) => {
        coldRequest = enabled ? Symbol('cold request') : undefined
      }
    : undefined

function miss() {
  return { value: null, ttlSecondsRemaining: null, bloomMiss: false }
}

export { multiCacheGetByAnyBatch }

export class ValkeyCache<K = string> extends BaseValkeyCache<K> {
  constructor(options: ValkeyCacheOptions<K>) {
    super({ runBackgroundRefresh: detachedBackgroundWork.run, ...options })
  }

  protected override getValueWithTtl(key: string) {
    if (coldRequest) return Promise.resolve(miss())
    return super.getValueWithTtl(key)
  }
  protected override getValuesWithTtl(keys: string[]) {
    if (coldRequest) return Promise.resolve(keys.map(miss))
    return super.getValuesWithTtl(keys)
  }
}
