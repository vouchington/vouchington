import { write } from '@data-stores/psql'
import { getEntityRelationUrlTables } from '../../services/entity-relations/url-tables.mts'

export async function insertTestCrawlDispatchPlanUrls(input: {
  ids: string[]
  hostname: string
  hostnameId: string
  actorId: string
}): Promise<void> {
  await write(
    `/* insertTestCrawlDispatchPlanUrls */
    INSERT INTO urls (id, url, hostname_id, pathname, search_params, created_by_id)
    SELECT id, 'https://' || $2 || '/' || id::text, $3::uuid, '/' || id::text, '{}'::jsonb, $4::uuid
    FROM unnest($1::uuid[]) id ORDER BY id`,
    [input.ids, input.hostname, input.hostnameId, input.actorId],
  )
}

export async function setTestCrawlDispatchPlanStates(input: {
  urlIds: string[]
  lastFetchSucceededAt: Date | null
  lastFetchFailedAt: Date | null
}): Promise<void> {
  await write(
    `/* setTestCrawlDispatchPlanStates */
    UPDATE url_crawl_states
    SET last_fetch_succeeded_at = $2::timestamptz,
        last_fetch_failed_at = $3::timestamptz
    WHERE url_id = ANY($1::uuid[])`,
    [input.urlIds, input.lastFetchSucceededAt, input.lastFetchFailedAt],
  )
}

export async function analyzeTestCrawlDispatchPlanTables(): Promise<void> {
  // Clean dead index entries from bulk state updates and populate the visibility map so
  // partial-index walks match steady-state autovacuumed tables in both custom and generic plans.
  await write(
    `/* vacuumTestCrawlDispatchPlanTables */ VACUUM (ANALYZE, INDEX_CLEANUP ON) urls, url_crawl_states`,
  )
  const tables = ['url_hostnames', 'crawls', 'user_profile_links', ...getEntityRelationUrlTables()]
  // ANALYZE needs identifiers for every URL relation in the current metadata.
  await write(
    `/* analyzeTestCrawlDispatchPlanTables */ ANALYZE ${tables.map(table => `"${table}"`).join(', ')}`,
  )
}
