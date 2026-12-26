import type { HackerNewsLookupTarget } from './hacker-news-references-types.mts'
import { getHackerNewsState } from './hacker-news-cache.mts'
import { read, write } from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'
import { canonicalizeUrl, isBareDomainUrl } from '@vouchington/utils/urls'
import { getHackerNewsWorkLimit, hackerNewsWorkConfig } from './hacker-news-work-limits.mts'

/**
 * Resolve terminal roots in batches, keeping transaction and worker reads live.
 */
export async function getHackerNewsLookupTargets(
  urlIds: readonly string[],
  options: QueryOptions = {},
): Promise<HackerNewsLookupTarget[]> {
  const ids = [...new Set(urlIds)]
  if (!ids.length) return []
  const targets = new Map<string, HackerNewsLookupTarget>()
  await hackerNewsWorkConfig.waitForInitialization()
  const batchSize = getHackerNewsWorkLimit('lookup_batch_size')
  for (let start = 0; start < ids.length; start += batchSize) {
    // no-mistakes-disable-next-line query-reached-per-item: one bounded lookup batch per slice.
    const rows = await lookupBatch(ids.slice(start, start + batchSize), options) // oxlint-disable-line no-await-in-loop -- serialize bounded reads
    for (const row of rows) {
      if (!isHackerNewsLookupTarget(row)) continue
      targets.set(row.id, row)
    }
  }
  return [...targets.values()]
}

export function isHackerNewsLookupTarget(row: HackerNewsLookupTarget): boolean {
  const canonical = canonicalizeUrl(row.url)
  return !!canonical && !isBareDomainUrl(canonical.url)
}

async function lookupBatch(
  ids: string[],
  options: QueryOptions,
): Promise<HackerNewsLookupTarget[]> {
  // A caller that names a pool reads that pool; only the default goes through the cache.
  if (!options.client && !options.query && options.readOnly === undefined) {
    const states = await getHackerNewsState(ids)
    return [...states.values()].map(({ id, url, created_at, looked_up_at }) => ({
      id,
      url,
      created_at: new Date(created_at),
      looked_up_at: looked_up_at ? new Date(looked_up_at) : null,
    }))
  }
  const { rows } = await read<HackerNewsLookupTarget>(
    `/* getHackerNewsLookupTargets */
      SELECT target.id, target.url, target.created_at, totals.looked_up_at
      FROM urls source
      JOIN urls target ON target.id = COALESCE(source.canonical_url_id, source.id)
      LEFT JOIN LATERAL (
        SELECT looked_up_at FROM url_hacker_news_totals
        WHERE url_id = target.id LIMIT 1
      ) totals ON TRUE
      WHERE source.id = ANY($1::uuid[])`,
    [ids],
    options,
  )
  return rows
}

/** Canonical ownership and post-write state must be checked against the writer. */
export function getPrimaryHackerNewsLookupTargets(
  urlIds: readonly string[],
  options: QueryOptions = {},
): Promise<HackerNewsLookupTarget[]> {
  return getHackerNewsLookupTargets(
    urlIds,
    options.client ? options : { ...options, query: options.query ?? write },
  )
}

/** Recent URLs refresh daily, then weekly, then monthly, for a finite retention window. */
export function getHackerNewsRefreshDelay(
  target: HackerNewsLookupTarget,
  now: number,
): number | null {
  const ageDays = (now - new Date(target.created_at).getTime()) / 86_400_000
  if (ageDays >= getHackerNewsWorkLimit('retention_days')) return null
  if (ageDays < getHackerNewsWorkLimit('recent_age_days'))
    return getHackerNewsWorkLimit('recent_refresh_hours') * 3_600_000
  if (ageDays < getHackerNewsWorkLimit('middle_age_days'))
    return getHackerNewsWorkLimit('middle_refresh_hours') * 3_600_000
  return getHackerNewsWorkLimit('older_refresh_hours') * 3_600_000
}

export function isHackerNewsLookupDue(target: HackerNewsLookupTarget, now: number): boolean {
  if (!target.looked_up_at) return true
  const elapsed = now - new Date(target.looked_up_at).getTime()
  const interval = getHackerNewsRefreshDelay(target, now)
  return elapsed >= (interval ?? getHackerNewsWorkLimit('retention_days') * 86_400_000)
}
