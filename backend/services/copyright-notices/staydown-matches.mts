import { write } from '@data-stores/psql'
import { enqueueStaydownHash } from '@queues/content-analysis/enqueues/image-jobs'
import sql, { type SQLStatement } from 'sql-template-strings'
import { drainBatchedWrite } from './bounded-reads.mts'
import { isCopyrightStaydownMatchingEnabled } from './config.mts'
import { staydownExactMatchCandidateEligibleSql } from './staydown-exact-match-sql.mts'
import { getCopyrightSweepLimits } from './work-limits.mts'

/**
 * Largest Hamming distance, out of 64 dHash bits, at which two images count as near-duplicates.
 * 8 bits (12.5%) tolerates re-encoding, resizing and mild colour shifts while keeping unrelated
 * pictures far outside (their expected distance is about 32). A match only asks staff to look, so
 * the threshold favours precision over recall.
 */
const copyrightStaydownMaxHammingDistance = 8

/** Queues near-duplicate matching for a newly created image. Does nothing while the switch is off. */
export async function enqueueCopyrightStaydownUploadMatch(imageId: string): Promise<void> {
  if (await isCopyrightStaydownMatchingEnabled()) await enqueueStaydownHash(imageId, 'upload')
}

/**
 * Records exact-copy matches when an image's file hash equals a confirmed staydown entry, for
 * staff review. Runs regardless of `copyright.staydownMatching`. The upload itself is untouched.
 * A copy already recorded as similar-looking becomes exact and keeps its review. Returns the number
 * of matches added or changed.
 */
export async function recordCopyrightStaydownExactMatch(input: {
  imageId: string
}): Promise<number> {
  const query = sql`/* recordCopyrightStaydownExactMatch */
    INSERT INTO copyright_staydown_matches (
      copyright_staydown_entry_id, image_id, uploaded_by_id, match_kind, hamming_distance
    )
    SELECT entry.id, image.id, image.created_by_id AS uploaded_by_id, 'exact', 0
    FROM images image
    JOIN copyright_staydown_entries entry ON entry.sha_256 = image.sha_256
    JOIN copyright_restrictions restriction ON restriction.id = entry.copyright_restriction_id
    WHERE image.id = ${input.imageId}::uuid
      AND `.append(staydownExactMatchCandidateEligibleSql()).append(sql`
    ORDER BY entry.id ASC NULLS LAST, image.id ASC NULLS LAST, uploaded_by_id ASC NULLS LAST
    ON CONFLICT (copyright_staydown_entry_id, image_id, uploaded_by_id) DO UPDATE
      SET match_kind = 'exact', hamming_distance = 0
      WHERE copyright_staydown_matches.match_kind = 'perceptual'
  `)
  const { rowCount } = await write(query)
  return rowCount ?? 0
}

/**
 * Records exact-copy matches for every live, unwithheld image placement currently attached to a
 * post whose file hash equals a confirmed staydown entry. Runs regardless of
 * `copyright.staydownMatching`. Returns the number of matches added or changed.
 */
export async function recordCopyrightStaydownExactMatchesForPost(postId: string): Promise<number> {
  const query = sql`/* recordCopyrightStaydownExactMatchesForPost */
    INSERT INTO copyright_staydown_matches (
      copyright_staydown_entry_id, image_id, uploaded_by_id, match_kind, hamming_distance
    )
    SELECT DISTINCT entry.id, image.id, image.created_by_id AS uploaded_by_id,
      'exact'::copyright_staydown_match_kinds, 0
    FROM image_placements binding
    JOIN media_placements placement ON placement.id = binding.placement_id
    JOIN images image ON image.id = binding.image_id
    JOIN copyright_staydown_entries entry ON entry.sha_256 = image.sha_256
    JOIN copyright_restrictions restriction ON restriction.id = entry.copyright_restriction_id
    WHERE binding.post_id = ${postId}::uuid
      AND placement.retired_at IS NULL
      AND placement.copyright_withheld_at IS NULL
      AND `.append(staydownExactMatchCandidateEligibleSql()).append(sql`
    ORDER BY entry.id ASC NULLS LAST, image.id ASC NULLS LAST, uploaded_by_id ASC NULLS LAST
    ON CONFLICT (copyright_staydown_entry_id, image_id, uploaded_by_id) DO UPDATE
      SET match_kind = 'exact', hamming_distance = 0
      WHERE copyright_staydown_matches.match_kind = 'perceptual'
  `)
  const { rowCount } = await write(query)
  return rowCount ?? 0
}

/**
 * Records exact-copy matches for every live, unwithheld surface placement owned by a user or
 * topic whose file hash equals a confirmed staydown entry. Runs regardless of
 * `copyright.staydownMatching`. Returns the number of matches added or changed.
 */
export async function recordCopyrightStaydownExactMatchesForSurfaceOwner(input: {
  surface: 'user' | 'topic'
  ownerId: string
}): Promise<number> {
  const ownerFilter =
    input.surface === 'user'
      ? sql`surface.user_id = ${input.ownerId}::uuid`
      : sql`surface.topic_id = ${input.ownerId}::uuid`
  return recordSurfaceMatches(ownerFilter)
}

/** Check both community slots and pictured links in one write per reconciliation page. */
export async function recordReconciledSurfaceMatches(communityIds: string[], linkIds: string[]) {
  if (!communityIds.length && !linkIds.length) return 0
  return recordSurfaceMatches(sql`(surface.community_id = ANY(${communityIds}::uuid[])
    OR surface.user_profile_link_id = ANY(${linkIds}::uuid[]))`)
}

async function recordSurfaceMatches(ownerFilter: SQLStatement) {
  const query = sql`/* recordCopyrightStaydownExactMatchesForSurfaceOwner */
    INSERT INTO copyright_staydown_matches (
      copyright_staydown_entry_id, image_id, uploaded_by_id, match_kind, hamming_distance
    )
    SELECT DISTINCT entry.id, image.id, image.created_by_id AS uploaded_by_id,
      'exact'::copyright_staydown_match_kinds, 0
    FROM image_surface_placements surface
    JOIN media_placements placement ON placement.id = surface.placement_id
    JOIN images image ON image.id = surface.image_id
    JOIN copyright_staydown_entries entry ON entry.sha_256 = image.sha_256
    JOIN copyright_restrictions restriction ON restriction.id = entry.copyright_restriction_id
    WHERE `
    .append(ownerFilter)
    .append(sql`
      AND placement.retired_at IS NULL
      AND placement.copyright_withheld_at IS NULL
      AND `)
    .append(staydownExactMatchCandidateEligibleSql()).append(sql`
    ORDER BY entry.id ASC NULLS LAST, image.id ASC NULLS LAST, uploaded_by_id ASC NULLS LAST
    ON CONFLICT (copyright_staydown_entry_id, image_id, uploaded_by_id) DO UPDATE
      SET match_kind = 'exact', hamming_distance = 0
      WHERE copyright_staydown_matches.match_kind = 'perceptual'
  `)
  // `.no-mistakes/postgres-locks.json` lists this call as unresolved because the caller supplies
  // `ownerFilter`. That is safe: every filter in this file is a plain comparison of owner ids, and
  // the statement has no FOR UPDATE, FOR SHARE, LOCK TABLE or advisory lock.
  const { rowCount } = await write(query)
  return rowCount ?? 0
}

/**
 * Stores the perceptual hash of a registered image the first time it is computed. Returns whether
 * an entry was filled.
 */
export async function fillCopyrightStaydownEntryHash(input: {
  imageId: string
  perceptualHash: string
}): Promise<boolean> {
  if (!(await isCopyrightStaydownMatchingEnabled())) return false
  // no-mistakes-disable-next-line query-reached-per-item: each capped update fills missing hashes and removes those entries from the next batch selection.
  const updated = await drainBatchedWrite(getCopyrightSweepLimits().batchSize, async limit => {
    const { rowCount } = await write(sql`/* fillCopyrightStaydownEntryHash */
      UPDATE copyright_staydown_entries
      SET perceptual_hash = ${input.perceptualHash}::bit(64)
      WHERE id IN (
        SELECT id FROM copyright_staydown_entries
        WHERE image_id = ${input.imageId} AND perceptual_hash IS NULL
        ORDER BY id ASC
        LIMIT ${limit}
      )
    `)
    return rowCount ?? 0
  })
  return updated > 0
}

/**
 * Records every registered image the new upload resembles within the documented distance, for
 * staff review. A registered image never matches itself. Returns the number of new matches.
 */
export async function recordCopyrightStaydownPerceptualMatches(input: {
  imageId: string
  perceptualHash: string
}): Promise<number> {
  if (!(await isCopyrightStaydownMatchingEnabled())) return 0
  const { rowCount } = await write(sql`/* recordCopyrightStaydownPerceptualMatches */
    INSERT INTO copyright_staydown_matches (
      copyright_staydown_entry_id, image_id, uploaded_by_id, match_kind, hamming_distance
    )
    SELECT entry.id, image.id, image.created_by_id, 'perceptual',
      bit_count(entry.perceptual_hash # ${input.perceptualHash}::bit(64))
    FROM images image
    JOIN copyright_staydown_entries entry ON entry.image_id <> image.id
    WHERE image.id = ${input.imageId} AND image.deleted_at IS NULL
      AND entry.perceptual_hash IS NOT NULL
      AND bit_count(entry.perceptual_hash # ${input.perceptualHash}::bit(64))
        <= ${copyrightStaydownMaxHammingDistance}
    ORDER BY entry.id ASC NULLS LAST, image.id ASC NULLS LAST, image.created_by_id ASC NULLS LAST
    ON CONFLICT (copyright_staydown_entry_id, image_id, uploaded_by_id) DO NOTHING
  `)
  return rowCount ?? 0
}
