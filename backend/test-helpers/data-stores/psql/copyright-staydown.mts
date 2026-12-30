import { beginTransaction, read, write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { selectStaffStaydownMatches } from '../../../services/copyright-notices/read-models-staff-staydown.mts'

export type TestStaydownEntry = {
  id: string
  copyright_restriction_id: string
  image_id: string
  sha_256: Buffer
  /** The 64-character bit string, or null until the perceptual hash is filled. */
  perceptual_hash: string | null
  exact_backfill_image_cursor: string | null
  exact_backfill_completed_at: Date | null
}

export type TestStaydownMatch = {
  id: string
  copyright_staydown_entry_id: string
  image_id: string
  uploaded_by_id: string
  match_kind: 'exact' | 'perceptual'
  hamming_distance: number
  reviewed_at: Date | null
  reviewed_by_id: string | null
}

/** Registry entries held for a case, one per confirmed restriction. */
export async function readCopyrightStaydownEntries(noticeId: string): Promise<TestStaydownEntry[]> {
  const { rows } = await read<TestStaydownEntry>(sql`/* readCopyrightStaydownEntries */
    SELECT entry.id, entry.copyright_restriction_id, entry.image_id, entry.sha_256,
      entry.perceptual_hash::text AS perceptual_hash,
      entry.exact_backfill_image_cursor, entry.exact_backfill_completed_at
    FROM copyright_staydown_entries entry
    JOIN copyright_restrictions restriction ON restriction.id = entry.copyright_restriction_id
    JOIN copyright_notice_targets target ON target.id = restriction.copyright_notice_target_id
    WHERE target.copyright_notice_id = ${noticeId}
    ORDER BY entry.id
  `)
  return rows
}

/** Matches recorded against a case's registry entries, reviewed or not. */
export async function readCopyrightStaydownMatches(noticeId: string): Promise<TestStaydownMatch[]> {
  const { rows } = await read<TestStaydownMatch>(sql`/* readCopyrightStaydownMatches */
    SELECT staydown_match.id, staydown_match.copyright_staydown_entry_id, staydown_match.image_id,
      staydown_match.uploaded_by_id, staydown_match.match_kind, staydown_match.hamming_distance,
      staydown_match.reviewed_at, staydown_match.reviewed_by_id
    FROM copyright_staydown_matches staydown_match
    JOIN copyright_staydown_entries entry ON entry.id = staydown_match.copyright_staydown_entry_id
    JOIN copyright_restrictions restriction ON restriction.id = entry.copyright_restriction_id
    JOIN copyright_notice_targets target ON target.id = restriction.copyright_notice_target_id
    WHERE target.copyright_notice_id = ${noticeId}
    ORDER BY staydown_match.id
  `)
  return rows
}

/** Matches recorded for one uploaded image across every case. */
export async function readCopyrightStaydownMatchesForImage(
  imageId: string,
): Promise<TestStaydownMatch[]> {
  const { rows } = await read<TestStaydownMatch>(sql`/* readCopyrightStaydownMatchesForImage */
    SELECT id, copyright_staydown_entry_id, image_id, uploaded_by_id, match_kind, hamming_distance,
      reviewed_at, reviewed_by_id
    FROM copyright_staydown_matches
    WHERE image_id = ${imageId}
    ORDER BY id
  `)
  return rows
}

/** Updates an entry's backfill cursor and completion timestamp in tests. */
export async function setCopyrightStaydownBackfillStateForTest(input: {
  entryId: string
  cursor: string | null
  completedAt: Date | null
}): Promise<void> {
  await write(sql`/* setCopyrightStaydownBackfillStateForTest */
    UPDATE copyright_staydown_entries
    SET exact_backfill_image_cursor = ${input.cursor}::uuid,
        exact_backfill_completed_at = ${input.completedAt}::timestamptz
    WHERE id = ${input.entryId}
  `)
}

/** Inserts a completed image with a caller-chosen SHA-256 for staydown copy tests. */
export async function insertTestImageForStaydownSha256(
  userId: string,
  sha256: Buffer,
): Promise<string> {
  const { rows } = await write<{ id: string }>(sql`/* insertTestImageForStaydownSha256 */
    INSERT INTO images (
      created_by_id, sha_256, upload_started_at, upload_completed_at, data, s3_key,
      openai_omni_moderation_results, is_flagged_by_openai_omni_moderation, openai_omni_moderation_created_at
    )
    VALUES (
      ${userId}, ${sha256}, NOW(), NOW(), '{}', encode(${sha256}, 'hex') || '-' || uuidv7()::text,
      '[]'::jsonb, false, NOW()
    )
    RETURNING id
  `)
  return rows[0]!.id
}

/** Reads an image's SHA-256 hash in staydown tests. */
export async function readImageSha256ForStaydownTest(imageId: string): Promise<Buffer> {
  const { rows } = await read<{ sha_256: Buffer }>(sql`/* readImageSha256ForStaydownTest */
    SELECT sha_256 FROM images WHERE id = ${imageId}
  `)
  return rows[0]!.sha_256
}

/** Adds an unwithheld target to an existing copyright notice in staydown tests. */
export async function insertCopyrightNoticeTargetForTest(input: {
  noticeId: string
  placementId: string
  placementRevision: number
}): Promise<void> {
  await write(sql`/* insertCopyrightNoticeTargetForTest */
    INSERT INTO copyright_notice_targets (
      copyright_notice_id, placement_id, placement_revision, hosted_use_url
    )
    VALUES (
      ${input.noticeId}::uuid, ${input.placementId}::uuid, ${input.placementRevision}::int,
      'https://example.test/staydown-second-target'
    )
  `)
}

/** Hard-purges a user row while preserving retained_user_identities in staydown tests. */
export async function hardPurgeUserForStaydownTest(userId: string): Promise<void> {
  await write(sql`/* hardPurgeUserForStaydownTest:delete */
    DELETE FROM users WHERE id = ${userId}::uuid
  `)
  await write(sql`/* hardPurgeUserForStaydownTest:mark */
    UPDATE retained_user_identities
    SET purged_at = CURRENT_TIMESTAMP
    WHERE id = ${userId}::uuid AND purged_at IS NULL
  `)
}

/** Reads staff-projected staydown matches for a notice directly in tests. */
export async function readStaffStaydownMatchesForTest(noticeId: string) {
  await using transaction = await beginTransaction()
  const result = await selectStaffStaydownMatches([noticeId], transaction)
  await transaction.commit()
  return result.get(noticeId)?.matches ?? []
}
export async function setStaydownEntrySha256ForTest(
  noticeId: string,
  sha256: Buffer,
): Promise<void> {
  await write(sql`/* setStaydownEntrySha256ForTest */
    UPDATE copyright_staydown_entries entry
    SET sha_256 = ${sha256}
    FROM copyright_restrictions restriction
    JOIN copyright_notice_targets target ON target.id = restriction.copyright_notice_target_id
    WHERE entry.copyright_restriction_id = restriction.id
      AND target.copyright_notice_id = ${noticeId}::uuid
  `)
}
