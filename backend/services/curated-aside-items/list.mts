import { createAsyncGeneratorFromCursor } from '@data-stores/psql'
import { caches } from '@services/entity-cache/caches'
import sql from 'sql-template-strings'
import { hydrateCuratedItems, type CachedCuratedRow } from './hydrate.mts'
import type { CuratedAsideItem, CuratedAsideType } from './types.mts'

// Fill from the primary so a lagging replica cannot repopulate an evicted entry.
export const getCuratedRowsCached = caches.curated_aside_items.cacheGetByAny(
  async (asideType: string) => {
    const rows: CachedCuratedRow[] = []
    for await (const row of createAsyncGeneratorFromCursor<CachedCuratedRow>(
      sql`/* listCuratedItems */
    SELECT
      cai.id,
      cai.aside_type,
      cai.entity_id,
      cai.position,
      cai.created_by_id,
      cai.created_at,
      rss_feed.deleted_at IS NOT NULL AS is_source_deleted
    FROM curated_aside_items cai
    LEFT JOIN rss_feeds rss_feed ON rss_feed.id = cai.rss_feed_id
    WHERE cai.aside_type = ${asideType}
      AND cai.deleted_at IS NULL
    ORDER BY cai.position ASC, cai.id ASC
  `,
      { readOnly: false },
    )) {
      rows.push(row)
    }
    return rows
  },
)

export async function listCuratedItems(asideType: CuratedAsideType): Promise<CuratedAsideItem[]> {
  return hydrateCuratedItems(asideType, (await getCuratedRowsCached(asideType)) ?? [])
}
