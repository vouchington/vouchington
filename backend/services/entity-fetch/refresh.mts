import { getPostMetricsByAny } from '@services/posts/metrics'
import { getTopicMetricsByAny } from '@services/topics/metrics'
import onError from '@modules/on-error'
import { caches } from '@services/entity-cache/caches'
import { fillFromPrimary } from '@services/entity-cache/fill-from-primary'
import { getPostCacheKeys, getTopicCacheKeys } from '@services/entity-cache/keys'

type RefreshFunction = (...keys: unknown[]) => Promise<void>

// user_metrics refresh lives in ./metrics.mts's refreshUserMetricsCache (split there originally
// since @services/entity-cache could not import @services/users/metrics without creating a
// users<->entity-cache cycle; that constraint no longer applies here since @services/entity-fetch
// already depends on both @services/users and @services/entity-cache).
export const refresh = {
  topic_metrics: wrap(async (...keys: unknown[]): Promise<void> => {
    const cacheKeys = await getTopicCacheKeys(...keys)
    if (cacheKeys.length > 0) {
      // Primary, like the miss fills: a lagging replica would re-cache an evicted experience count.
      await caches.topic_metrics.refreshById(cacheKeys, key =>
        getTopicMetricsByAny(key, { readOnly: false }),
      )
    }
  }),
  post_metrics: wrap(async (...keys: unknown[]): Promise<void> => {
    const cacheKeys = await getPostCacheKeys(...keys)
    if (cacheKeys.length > 0) {
      await caches.post_metrics.refreshById(
        cacheKeys,
        fillFromPrimary((key: string) => getPostMetricsByAny(key)),
      )
    }
  }),
}

function wrap(fn: RefreshFunction): RefreshFunction {
  return async (...keys: unknown[]): Promise<void> => {
    try {
      return await fn(...keys)
    } catch (err) {
      onError(err as Error)
      throw err
    }
  }
}
