import { beginTransaction, write } from '@data-stores/psql'
import type { TransactionQuery } from '@data-stores/psql/types'
import sql from 'sql-template-strings'
import { staydownExactMatchCandidateEligibleSql } from './staydown-exact-match-sql.mts'
import type { CopyrightSweepIdPage } from './sweep-id-pages.mts'
import { getCopyrightSweepLimits } from './work-limits.mts'

type PendingEntryRow = {
  id: string
  image_id: string | null
  media_upload_id: string | null
  sha_256: Buffer
  exact_backfill_asset_cursor: string | null
  copyright_notice_id: string
}

type BackfillPageRow = {
  has_more: boolean
  last_asset_id: string | null
  inserted_count: number
}

/**
 * Finds confirmed staydown entries whose exact-copy backfill has not completed yet, ordered by
 * entry id so the sweep walks forward cleanly. Reads the primary because moderation sweeps must
 * not miss a freshly committed confirmation.
 */
export async function searchPendingStaydownBackfillEntryIds(page: {
  after?: string
  limit?: number
  ids?: readonly string[]
  query?: TransactionQuery
}): Promise<CopyrightSweepIdPage> {
  const limit = page.limit ?? getCopyrightSweepLimits('staydown').batchSize
  const ids = page.ids ? [...page.ids] : null
  const statement = sql`/* searchPendingStaydownBackfillEntryIds */
    SELECT entry.id
    FROM copyright_staydown_entries entry
    WHERE entry.exact_backfill_completed_at IS NULL
      AND (${ids}::uuid[] IS NULL OR entry.id = ANY(${ids}::uuid[]))`
  if (page.after) statement.append(sql` AND entry.id > ${page.after}::uuid`)
  statement.append(sql`
    ORDER BY entry.id ASC
    LIMIT ${limit + 1}
  `)
  const { rows } = await (page.query ?? write)<{ id: string }>(statement)
  const pageRows = rows.slice(0, limit)
  const hasMore = rows.length > limit
  return {
    results: pageRows.map(row => row.id),
    page_info: {
      has_next_page: hasMore,
      start_cursor: pageRows[0]?.id ?? null,
      end_cursor: hasMore ? (pageRows.at(-1)?.id ?? null) : null,
    },
  }
}

/**
 * Scans one bounded page of existing images or completed uploads by digest and ID, inserts exact-copy alerts for eligible rows, and advances the
 * entry's cursor without taking a row lock.
 *
 * Overlapping runs are safe: a repeated match changes nothing unless it was recorded as
 * similar-looking, which becomes exact and keeps its review, and the cursor update
 * only moves forward (or completes only when the cursor has not moved since this transaction read
 * it). If another run raced ahead, the next sweep finishes any remaining pages.
 */
export async function backfillCopyrightStaydownExactMatchesPage(
  entryId: string,
  batchSize?: number,
  options?: { query?: TransactionQuery },
): Promise<{ inserted: number; hasMore: boolean }> {
  const limit = batchSize ?? getCopyrightSweepLimits('staydown').batchSize
  await using owned = options?.query ? undefined : await beginTransaction()
  const transaction = options?.query ?? owned!
  const { rows: entryRows } = await transaction<PendingEntryRow>(sql`
    /* backfillCopyrightStaydownExactMatchesPage:readEntry */
    SELECT entry.id, entry.image_id, entry.media_upload_id, entry.sha_256, entry.exact_backfill_asset_cursor,
      restriction.copyright_notice_id
    FROM copyright_staydown_entries entry
    JOIN copyright_restrictions restriction ON restriction.id = entry.copyright_restriction_id
    WHERE entry.id = ${entryId}::uuid
      AND entry.exact_backfill_completed_at IS NULL
  `)
  const entry = entryRows[0]
  if (!entry) {
    await owned?.commit()
    return { inserted: 0, hasMore: false }
  }

  const cursor = entry.exact_backfill_asset_cursor
  const query = entry.media_upload_id
    ? uploadMatchPage(entry, limit)
    : sql`/* backfillCopyrightStaydownExactMatchesPage:scan */
    WITH page AS (
      SELECT image.id, image.created_by_id, image.deleted_at, image.upload_completed_at
      FROM images image
      WHERE image.sha_256 = ${entry.sha_256}
        AND (${cursor}::uuid IS NULL OR image.id > ${cursor}::uuid)
      ORDER BY image.id ASC
      LIMIT ${limit + 1}
    ),
    windowed AS (
      SELECT id, created_by_id, deleted_at, upload_completed_at
      FROM page
      ORDER BY id ASC
      LIMIT ${limit}
    ),
    matched AS (
      INSERT INTO copyright_staydown_matches (
        copyright_staydown_entry_id, image_id, uploaded_by_id, match_kind, hamming_distance
      )
      SELECT entry.id, image.id, image.created_by_id, 'exact', 0
      FROM windowed image
      CROSS JOIN (SELECT ${entry.id}::uuid AS id, ${entry.image_id}::uuid AS image_id) entry
      CROSS JOIN (SELECT ${entry.copyright_notice_id}::uuid AS copyright_notice_id) restriction
      WHERE `.append(staydownExactMatchCandidateEligibleSql()).append(sql`
      ORDER BY entry.id ASC NULLS LAST, image.id ASC NULLS LAST, image.created_by_id ASC NULLS LAST
      ON CONFLICT (copyright_staydown_entry_id, image_id, uploaded_by_id) DO UPDATE
        SET match_kind = 'exact', hamming_distance = 0
        WHERE copyright_staydown_matches.match_kind = 'perceptual'
      RETURNING id
    )
    SELECT
      (SELECT count(*)::int FROM page) > ${limit} AS has_more,
      (SELECT id FROM windowed ORDER BY id DESC LIMIT 1) AS last_asset_id,
      (SELECT count(*)::int FROM matched) AS inserted_count
  `)
  const { rows: pageRows } = await transaction<BackfillPageRow>(query)
  const result = pageRows[0]!

  if (result.has_more && result.last_asset_id) {
    await transaction(sql`/* backfillCopyrightStaydownExactMatchesPage:advance */
      UPDATE copyright_staydown_entries
      SET exact_backfill_asset_cursor = ${result.last_asset_id}::uuid
      WHERE id = ${entry.id}::uuid
        AND exact_backfill_completed_at IS NULL
        AND (
          exact_backfill_asset_cursor IS NULL
          OR exact_backfill_asset_cursor < ${result.last_asset_id}::uuid
        )
    `)
  } else {
    await transaction(sql`/* backfillCopyrightStaydownExactMatchesPage:complete */
      UPDATE copyright_staydown_entries
      SET exact_backfill_asset_cursor = COALESCE(${result.last_asset_id}::uuid, exact_backfill_asset_cursor),
          exact_backfill_completed_at = CURRENT_TIMESTAMP
      WHERE id = ${entry.id}::uuid
        AND exact_backfill_completed_at IS NULL
        AND exact_backfill_asset_cursor IS NOT DISTINCT FROM ${cursor}::uuid
    `)
  }

  await owned?.commit()
  return { inserted: result.inserted_count, hasMore: result.has_more }
}

// Use the same conflict key as completion. A late upload can be seen by both paths.
function uploadMatchPage(entry: PendingEntryRow, limit: number) {
  const scan = sql`/* backfillCopyrightStaydownExactMatchesPage:uploads */
    WITH page AS (
      SELECT id, user_id FROM media_uploads
      WHERE status = 'complete' AND user_id IS NOT NULL
        AND sha256 = ${entry.sha_256} AND id <> ${entry.media_upload_id}::uuid`
  if (entry.exact_backfill_asset_cursor)
    scan.append(sql` AND id > ${entry.exact_backfill_asset_cursor}::uuid`)
  return scan.append(sql`
      ORDER BY id LIMIT ${limit + 1}
    ), windowed AS (
      SELECT id, user_id FROM page ORDER BY id LIMIT ${limit}
    ), matched AS (
      INSERT INTO copyright_staydown_matches
        (copyright_staydown_entry_id, media_upload_id, uploaded_by_id, match_kind, hamming_distance)
      SELECT ${entry.id}, id, user_id, 'exact', 0 FROM windowed
      ORDER BY id
      ON CONFLICT (media_upload_id, copyright_staydown_entry_id) DO NOTHING
      RETURNING id
    )
    SELECT (SELECT count(*) FROM page) > ${limit} AS has_more,
      (SELECT id FROM windowed ORDER BY id DESC LIMIT 1) AS last_asset_id,
      (SELECT count(*)::int FROM matched) AS inserted_count
  `)
}
