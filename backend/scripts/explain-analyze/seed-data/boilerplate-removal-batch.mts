import { getMinUuidv7ForDate } from '@modules/utils'
import { beginTransaction, write, type TransactionQuery } from '@data-stores/psql'
import { crawlSeedUuid, SEED_PREFIX, seedUuid, seedUuidAtTimestamp } from './common.mts'
import { resolveSeedAnchor } from './seed-anchor.mts'

export const BOILERPLATE_BATCH_HOSTNAME_COUNT = 50
export const BOILERPLATE_BATCH_PATHS_PER_HOSTNAME = 3
const URLS_PER_PATH = 4
const CRAWL_HISTORY_COUNT = 2_000
const CRAWL_HISTORY_WINDOW_MS = 20 * 60 * 60 * 1000
/** Sorts just before the first seeded hostname, so a scenario cursor starts the sweep right here. */
export const BOILERPLATE_BATCH_CURSOR = `${SEED_PREFIX}-9a00-7000-8000-000000000000`
const HOSTNAME_TAG = '9a'

/** Keeps the batch visible only to its scenario and the captured plans. */
export async function withBoilerplateRemovalBatch(
  run: (transaction: TransactionQuery) => Promise<void>,
): Promise<void> {
  try {
    await using transaction = await beginTransaction()
    await seedBoilerplateRemovalBatch(transaction)
    await run(transaction)
  } finally {
    // Rollback restores statistics rows, but relation tuple counts are updated in place.
    await write(
      '/* analyzeAfterBoilerplateRemovalBatch */ ANALYZE url_hostnames, urls, crawls, hostname_path_boilerplate_removals',
    )
  }
}

/** Fifty crawlable hostnames, each with three parent paths of four recently crawled HTML pages. */
async function seedBoilerplateRemovalBatch(transaction: TransactionQuery): Promise<void> {
  const pagesPerHostname = BOILERPLATE_BATCH_PATHS_PER_HOSTNAME * URLS_PER_PATH
  const rows = Array.from({ length: BOILERPLATE_BATCH_HOSTNAME_COUNT }, (_, hostIndex) =>
    Array.from({ length: pagesPerHostname }, (_unused, pageIndex) => {
      const index = (hostIndex + 1) * 100 + pageIndex
      const hostname = `seed-boilerplate-${hostIndex}.example.com`
      const section = pageIndex % BOILERPLATE_BATCH_PATHS_PER_HOSTNAME
      return {
        hostname_id: seedUuid(hostIndex + 1, HOSTNAME_TAG),
        hostname,
        url_id: seedUuid(index, HOSTNAME_TAG),
        crawl_id: crawlSeedUuid(index, HOSTNAME_TAG),
        url: `https://${hostname}/section-${section}/page-${pageIndex}`,
        pathname: `/section-${section}/page-${pageIndex}`,
      }
    }),
  ).flat()
  const payload = JSON.stringify(rows)
  await transaction(
    `/* seedBoilerplateRemovalBatch:hostnames */ INSERT INTO url_hostnames
      (id, hostname, is_crawlable, age_threshold_days, crawl_swept_at, publicly_introduced_at)
    SELECT DISTINCT hostname_id, hostname, TRUE, 7, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
    FROM jsonb_to_recordset($1::jsonb) AS seed(hostname_id uuid, hostname text)
    ON CONFLICT DO NOTHING`,
    [payload],
  )
  await transaction(
    `/* seedBoilerplateRemovalBatch:urls */ INSERT INTO urls (id, url, hostname_id, pathname, search_params)
    SELECT url_id, url, hostname_id, pathname, '{}'::jsonb
    FROM jsonb_to_recordset($1::jsonb)
      AS seed(url_id uuid, hostname_id uuid, url text, pathname text)
    ON CONFLICT DO NOTHING`,
    [payload],
  )
  await transaction(
    `/* seedBoilerplateRemovalBatch:crawls */ INSERT INTO crawls
      (id, url_id, markdown, response_status_code, completed_at, html_sha256,
       html_snapshot_uploaded_at)
    SELECT crawl_id, url_id, '', 200, CURRENT_TIMESTAMP, sha256(url_id::text::bytea),
      CURRENT_TIMESTAMP
    FROM jsonb_to_recordset($1::jsonb) AS seed(crawl_id uuid, url_id uuid)
    ON CONFLICT DO NOTHING`,
    [payload],
  )
  // Keep the first hostname's twelve selected pairs unchanged while representing unrelated crawl history.
  // All noise uses the other owned batch URLs and rolls back with them.
  const historyUrls = rows.slice(pagesPerHostname)
  const anchorMs = resolveSeedAnchor(process.env.EXPLAIN_SEED_ANCHOR_DATE).dayAnchorMs
  const anchor = new Date(anchorMs)
  const monthStartMs = Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth(), 1)
  // A first-day anchor needs the full window after month start, keeping all noise with the targets.
  const historyEndMs = Math.max(anchorMs, monthStartMs + CRAWL_HISTORY_WINDOW_MS)
  const history = Array.from({ length: CRAWL_HISTORY_COUNT }, (_unused, index) => ({
    crawl_id: seedUuidAtTimestamp(
      historyEndMs - Math.floor((index * CRAWL_HISTORY_WINDOW_MS) / CRAWL_HISTORY_COUNT),
      0x9b0000000000 + index,
    ),
    url_id: historyUrls[index % historyUrls.length]!.url_id,
  }))
  await transaction(
    `/* seedBoilerplateRemovalBatch:unrelatedCrawlHistory */ INSERT INTO crawls
      (id, url_id, markdown, response_status_code, completed_at, html_sha256,
       html_snapshot_uploaded_at)
    SELECT crawl_id, url_id, '', 200, uuid_extract_timestamp(crawl_id),
      sha256(url_id::text::bytea), uuid_extract_timestamp(crawl_id)
    FROM jsonb_to_recordset($1::jsonb) AS seed(crawl_id uuid, url_id uuid)
    ON CONFLICT DO NOTHING`,
    [JSON.stringify(history)],
  )
  const oldPrefix = getMinUuidv7ForDate(new Date(Date.now() - 40 * 86_400_000)).slice(0, 24)
  await transaction(
    `/* seedBoilerplateRemovalBatch:oldHistory */ INSERT INTO hostname_path_boilerplate_removals(id,hostname_id,parent_path)
     SELECT ($1 || lpad(n::text,12,'0'))::uuid,$2,'/section-0' FROM generate_series(1,10000)n`,
    [oldPrefix, seedUuid(1, HOSTNAME_TAG)],
  )
  await transaction(
    `/* seedBoilerplateRemovalBatch:recentOtherPaths */ INSERT INTO hostname_path_boilerplate_removals(hostname_id,parent_path)
     SELECT $1,'/unrelated-' || n FROM generate_series(1,10000)n`,
    [seedUuid(1, HOSTNAME_TAG)],
  )
  await transaction(
    `/* seedBoilerplateRemovalBatch:analyze */ ANALYZE url_hostnames, urls, crawls, hostname_path_boilerplate_removals`,
  )
}
