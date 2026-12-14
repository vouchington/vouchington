import { read, write } from '@data-stores/psql'
import { encryptSecret } from '@modules/token-secrets/encryption'
import { copyrightSubmissionPurpose } from '@services/copyright-notices/submissions'
import { seedUser } from '../run-support.mts'
import { seedDueCaseEvidenceVolume } from './copyright-case-purge-volume.mts'
import { postSeedTimestampMs, seedUuid, seedUuidAtTimestamp } from './common.mts'

const DAY_MS = 86_400_000

/**
 * One due case behind hundreds of cases that must never be read: recent cases that are not yet
 * due, and old cases of a jurisdiction the purge does not own. The idempotent fixture stays in this
 * disposable EXPLAIN database until the worktree database is removed.
 */
export async function seedPurgeCases(): Promise<string> {
  const dueId = seedUuidAtTimestamp(postSeedTimestampMs(0) - 2_700 * DAY_MS, 0)
  const recentPrefix = seedUuidAtTimestamp(postSeedTimestampMs(0) - 5 * DAY_MS, 0).slice(0, 24)
  const otherPrefix = seedUuidAtTimestamp(postSeedTimestampMs(0) - 2_800 * DAY_MS, 0).slice(0, 24)
  await write(
    `/* seedExplainCopyrightPurgeCases */
    INSERT INTO copyright_notices
      (id, jurisdiction, legal_basis, received_at, last_legal_activity_at, claimant_user_id,
       claimant_contact_ciphertext, work_description, policy_version)
    SELECT cases.id, cases.jurisdiction::copyright_jurisdictions, 'copyright', cases.at, cases.at,
      $4::uuid, 'synthetic-ciphertext', 'EXPLAIN purge fixture', 'explain-fixture'
    FROM (
      SELECT $1::uuid AS id, 'us_dmca' AS jurisdiction, NOW() - INTERVAL '2700 days' AS at
      UNION ALL
      SELECT ($2::text || lpad(n::text, 12, '0'))::uuid, 'us_dmca', NOW() - INTERVAL '5 days'
        FROM generate_series(1, 300) AS n
      UNION ALL
      SELECT ($3::text || lpad(n::text, 12, '0'))::uuid, 'other', NOW() - INTERVAL '2800 days'
        FROM generate_series(1, 300) AS n
    ) cases WHERE NOT EXISTS (SELECT 1 FROM copyright_notices existing WHERE existing.id = cases.id)`,
    [dueId, recentPrefix, otherPrefix, seedUser.id],
  )
  await seedDueCaseEvidence(dueId)
  const parties = Array.from({ length: 201 }, (_, i) => seedUuid(i, 'c2'))
  await write(
    `/* seedCopyrightPurgePartyUsers */
    INSERT INTO retained_user_identities (id)
    SELECT unnest($1::uuid[]) ON CONFLICT DO NOTHING`,
    [parties],
  )
  await write(
    `/* seedCopyrightPurgeParties */
    INSERT INTO copyright_notice_party_identities (copyright_notice_id, account_user_id)
    SELECT $1, unnest($2::uuid[]) ON CONFLICT DO NOTHING`,
    [dueId, parties],
  )
  // Keep the party lookup selective even when the due case spans several keyset pages.
  await write(
    `/* seedCopyrightPurgeUnrelatedParties */
    INSERT INTO copyright_notice_party_identities (copyright_notice_id, account_user_id)
    SELECT ($1::text || lpad(n::text, 12, '0'))::uuid, party.id
    FROM generate_series(1, 100) AS n CROSS JOIN unnest($2::uuid[]) AS party(id)
    ON CONFLICT DO NOTHING`,
    [recentPrefix, parties.slice(0, 100)],
  )
  await write(
    `/* seedCopyrightPurgeOtherSubmissions */
    INSERT INTO copyright_notice_submissions
      (id, copyright_notice_id, kind, received_at, source_kind, body_ciphertext)
    SELECT ($1::text || lpad(n::text, 12, '0'))::uuid,
      ($2::text || lpad((1 + n % 300)::text, 12, '0'))::uuid,
      'supplement', NOW(), 'staff', 'explain'
    FROM generate_series(1, 10000) AS n ON CONFLICT DO NOTHING`,
    [seedUuid(0, 'c3').slice(0, 24), recentPrefix],
  )
  await write(
    `/* seedCopyrightPurgeOtherHolds */
    INSERT INTO copyright_case_preservation_holds (id, copyright_notice_id, kind, placed_by_id)
    SELECT ($1::text || lpad(n::text, 12, '0'))::uuid,
      ($2::text || lpad(n::text, 12, '0'))::uuid, 'court_request', $3::uuid
    FROM generate_series(1, 300) AS n ON CONFLICT DO NOTHING`,
    [seedUuid(0, 'c8').slice(0, 24), recentPrefix, seedUser.id],
  )
  await write(
    `/* seedCopyrightPurgeClaims */
    INSERT INTO copyright_notice_storage_objects (storage_key, is_deletion_claimed, case_purge_key)
    SELECT 'explain-claim-' || n, true, keys.id
    FROM unnest($1::uuid[]) WITH ORDINALITY AS keys(id,n)
    ON CONFLICT (storage_key) DO NOTHING`,
    [Array.from({ length: 100 }, (_, i) => seedUuid(Math.floor(i / 2), 'c1'))],
  )
  await write(`/* seedExplainCopyrightPurgeCases:analyze */
    ANALYZE copyright_notices, copyright_notice_storage_objects, copyright_notice_party_identities,
      copyright_notice_submissions, copyright_case_preservation_holds`)
  return dueId
}

/** One evidence artifact and one linked email intake, each behind its own registry row. */
async function seedDueCaseEvidence(dueId: string): Promise<void> {
  const submissionId = seedUuid(0, 'c4')
  const artifactObjectId = seedUuid(0, 'c5')
  const emailObjectId = seedUuid(0, 'c6')
  const emailId = seedUuid(0, 'c7')
  const { rows } = await read<{ id: string }>(
    `/* seedExplainCopyrightPurgeCases:mediaType */ SELECT id::text FROM media_types LIMIT 1`,
  )
  const mediaTypeId = rows[0]?.id
  if (!mediaTypeId) throw new Error('Development seed must include a media type')
  await write(
    `/* seedExplainCopyrightPurgeCases:objects */
    INSERT INTO copyright_notice_storage_objects (id, storage_key)
    VALUES ($1::uuid, 'explain-purge-artifact'), ($2::uuid, 'explain-purge-email')
    ON CONFLICT (id) DO NOTHING`,
    [artifactObjectId, emailObjectId],
  )
  await write(
    `/* seedExplainCopyrightPurgeCases:submission */
    INSERT INTO copyright_notice_submissions
      (id, copyright_notice_id, kind, received_at, source_kind, body_ciphertext)
    VALUES ($1::uuid, $2::uuid, 'supplement', NOW() - INTERVAL '2700 days', 'staff', $3::text)
    ON CONFLICT (id) DO NOTHING`,
    [submissionId, dueId, encryptSecret('{}', copyrightSubmissionPurpose(submissionId))],
  )
  await write(
    `/* seedExplainCopyrightPurgeCases:artifact */
    INSERT INTO copyright_notice_evidence_artifacts
      (copyright_notice_submission_id, storage_object_id, sha256, media_type_id, byte_size)
    VALUES ($1::uuid, $2::uuid, decode(repeat('22', 32), 'hex'), $3::bigint, 1)
    ON CONFLICT (copyright_notice_submission_id, storage_object_id) DO NOTHING`,
    [submissionId, artifactObjectId, mediaTypeId],
  )
  await write(
    `/* seedExplainCopyrightPurgeCases:email */
    INSERT INTO copyright_notice_email_intakes
      (id, amazon_ses_message_id, received_at, raw_storage_object_id, raw_sha256,
       raw_storage_key_sha256, raw_media_type_id, raw_byte_size, spf_verdict, dkim_verdict, dmarc_verdict, spam_verdict,
       virus_verdict, copyright_notice_id, link_kind)
    VALUES ($1::uuid, 'explain-purge-email', NOW() - INTERVAL '2700 days', $2::uuid,
      decode(repeat('33', 32), 'hex'), sha256(convert_to('explain-purge-email', 'UTF8')),
      $3::bigint, 1, 'pass', 'pass', 'pass', 'pass', 'pass', $4::uuid, 'initial')
    ON CONFLICT (id) DO NOTHING`,
    [emailId, emailObjectId, mediaTypeId, dueId],
  )
  // Filing the submission and link advanced the case's legal activity to now; the case must stay due.
  await write(
    `/* seedExplainCopyrightPurgeCases:dueActivity */
    UPDATE copyright_notices SET last_legal_activity_at = NOW() - INTERVAL '2700 days'
    WHERE id = $1::uuid`,
    [dueId],
  )
  await seedDueCaseEvidenceVolume(dueId, submissionId)
}
