import '@data-stores/valkey-core/app-integration'
import { detachedBackgroundWork } from '@modules/utils/detached-background-work'
import { ValkeyCache as BaseValkeyCache, multiCacheGetByAnyBatch } from 'valkyries/cache'
import type { CachePolicy } from './cache-definitions.mts'
import type { ValkeyCacheOptions } from 'valkyries'

export type EntityCacheEntry = {
  value: string | Buffer | Record<string, unknown> | null
  ttlSecondsRemaining: number | null
  bloomMiss: boolean
}

/** A single read also carries the token that keeps a miss from joining a load older than a delete. */
export type EntitySingleCacheEntry = EntityCacheEntry & { invalidationToken: string | null }

// Each cold request gets its own identity so process-local memoization can
// reuse values loaded during that request. Production has no test controls.
let coldRequest: symbol | undefined
export const testCacheReads =
  process.env.NODE_ENV === 'test'
    ? {
        get coldRequest() {
          return coldRequest
        },
        setBypass(enabled: boolean) {
          coldRequest = enabled ? Symbol('cold request') : undefined
        },
      }
    : undefined

function miss() {
  return { value: null, ttlSecondsRemaining: null, bloomMiss: false }
}

export { multiCacheGetByAnyBatch }

export class ValkeyCache<K = string> extends BaseValkeyCache<K> {
  constructor(options: ValkeyCacheOptions<K> & CachePolicy) {
    const prefix =
      'suffix' in options && options.suffix !== undefined
        ? `${options.prefix}:${options.suffix}`
        : options.prefix
    super({ runBackgroundRefresh: detachedBackgroundWork.run, ...options, prefix })
  }

  protected override getValueWithTtl(key: string): Promise<EntitySingleCacheEntry> {
    if (testCacheReads?.coldRequest) {
      return Promise.resolve({ ...miss(), invalidationToken: null })
    }
    return super.getValueWithTtl(key)
  }
  protected override getValuesWithTtl(keys: string[]): Promise<EntityCacheEntry[]> {
    if (testCacheReads?.coldRequest) return Promise.resolve(keys.map(miss))
    return super.getValuesWithTtl(keys)
  }
}
