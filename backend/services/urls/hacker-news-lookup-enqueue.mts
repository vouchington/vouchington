import type { HackerNewsLookupTarget } from './hacker-news-references-types.mts'
import { hackerNewsWorkConfig } from './hacker-news-work-limits.mts'
import onError from '@modules/on-error'
import { enqueueHackerNewsLookups } from '@queues/hacker-news/enqueues'
import type { QueryOptions } from '@data-stores/psql/types'
import {
  getHackerNewsLookupTargets,
  getPrimaryHackerNewsLookupTargets,
  isHackerNewsLookupDue,
  isHackerNewsLookupTarget,
} from './hacker-news-lookup-state.mts'

/** Admission is best effort: Algolia and queue outages never fail ingestion or detail reads. */
export async function enqueueMissingHackerNewsLookups(
  urlIds: readonly string[],
  options: QueryOptions = {},
  resolved?: HackerNewsLookupTarget[],
): Promise<void> {
  try {
    if (resolved) await hackerNewsWorkConfig.waitForInitialization()
    const targets = resolved
      ? resolved.filter(isHackerNewsLookupTarget)
      : options.readOnly === false
        ? await getPrimaryHackerNewsLookupTargets(urlIds, options)
        : await getHackerNewsLookupTargets(urlIds, options)
    const now = Date.now()
    await enqueueHackerNewsLookups(
      targets.flatMap(target => (isHackerNewsLookupDue(target, now) ? [target.id] : [])),
    )
  } catch (err) {
    onError(
      err instanceof Error ? err : new Error('Hacker News lookup admission failed', { cause: err }),
    )
  }
}
