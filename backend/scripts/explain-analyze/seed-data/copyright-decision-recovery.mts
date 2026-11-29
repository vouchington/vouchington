import { randomInt } from 'node:crypto'
import { write } from '@data-stores/psql'
import { upsertMediaTypes } from '@services/urls/media-types'
import { seedUser } from '../run-support.mts'
import { seedUuidAtTimestamp } from './common.mts'

const RECOVERY_ASSESSED_PER_ARM = 8_000
const RECOVERY_UNASSESSED_PER_ARM = 1_500
const RECOVERY_EXTRA_STAFF = 200

function makeTimestampedIds(baseMs: number, count: number, stepMs = 1, offsetMs = 0): string[] {
  return Array.from({ length: count }, (_, index) =>
    seedUuidAtTimestamp(baseMs + offsetMs + index * stepMs, index % 4096),
  )
}

export async function seedCopyrightDecisionRecovery() {
  // Earliest 1970 timestamps keep this recovery cohort ahead of any shared 2026 fixtures.
  const baseMs = Date.UTC(1970, 0, 1, 1) + randomInt(60_000)
  const perArm = RECOVERY_ASSESSED_PER_ARM + RECOVERY_UNASSESSED_PER_ARM
  // Interleave form (even ms) and email (odd ms) IDs so unassessed rows from both arms sit
  // together at the tail behind the assessed prefix, matching chronological UUIDv7 arrival.
  const formNotices = makeTimestampedIds(baseMs, perArm, 2, 0)
  const formSubs = makeTimestampedIds(baseMs, perArm, 2, 0)
  const formIntakes = makeTimestampedIds(baseMs + 500_000, perArm)
  const formReviews = makeTimestampedIds(baseMs + 600_000, perArm)
  const formAssessIds = makeTimestampedIds(baseMs + 700_000, RECOVERY_ASSESSED_PER_ARM)

  const emailNotices = makeTimestampedIds(baseMs, perArm, 2, 1)
  const emailSubs = makeTimestampedIds(baseMs, perArm, 2, 1)
  const emailReceipts = makeTimestampedIds(baseMs + 800_000, perArm)
  const emailLinks = makeTimestampedIds(baseMs + 900_000, perArm)
  const emailAssessIds = makeTimestampedIds(baseMs + 1_000_000, RECOVERY_ASSESSED_PER_ARM)
  const extraStaffSubs = makeTimestampedIds(baseMs + perArm * 2 + 100, RECOVERY_EXTRA_STAFF)
  const mediaTypeId = await upsertMediaTypes('message/rfc822')

  await write(
    `/* seedRec:formNotices */ INSERT INTO copyright_notices
      (id, jurisdiction, legal_basis, received_at, claimant_user_id, claimant_contact_ciphertext, work_description, policy_version)
      SELECT id, 'us_dmca', 'copyright', CURRENT_TIMESTAMP - interval '5 days', $2::uuid, 'v1:explain', 'Recovery form fixture', 'v1'
      FROM unnest($1::uuid[]) AS t(id)`,
    [formNotices, seedUser.id],
  )
  await write(
    `/* seedRec:formSubs */ INSERT INTO copyright_notice_submissions
      (id, copyright_notice_id, kind, received_at, source_kind, body_ciphertext, submitted_by_id)
      SELECT id, notice_id, 'notice', CURRENT_TIMESTAMP - interval '5 days', 'signed_in_form', 'v1:explain', $3::uuid
      FROM unnest($1::uuid[], $2::uuid[]) AS t(id, notice_id)`,
    [formSubs, formNotices, seedUser.id],
  )
  await write(
    `/* seedRec:formIntakes */ INSERT INTO copyright_notice_form_intakes
      (id, copyright_notice_id, copyright_notice_submission_id, requester_user_id, requester_identity_sha256,
        idempotency_key, request_sha256, has_good_faith_belief, has_accuracy_authority_under_penalty_of_perjury, electronic_signature_ciphertext)
      SELECT id, notice_id, sub_id, $4::uuid, sha256(uuid_send(id)), id, sha256(uuid_send(id)), true, true, 'v1:sig'
      FROM unnest($1::uuid[], $2::uuid[], $3::uuid[]) AS t(id, notice_id, sub_id)`,
    [formIntakes, formNotices, formSubs, seedUser.id],
  )
  await write(
    `/* seedRec:formReviews */ INSERT INTO copyright_notice_form_intake_reviews
      (id, copyright_notice_form_intake_id, is_accepted, reviewed_at, reviewed_by_id, rationale_ciphertext)
      SELECT id, intake_id, true, CURRENT_TIMESTAMP - interval '4 days', $3::uuid, 'v1:rat'
      FROM unnest($1::uuid[], $2::uuid[]) AS t(id, intake_id)`,
    [formReviews, formIntakes, seedUser.id],
  )
  await write(
    `/* seedRec:emailNotices */ INSERT INTO copyright_notices
      (id, jurisdiction, legal_basis, received_at, claimant_contact_ciphertext, work_description, policy_version)
      SELECT id, 'us_dmca', 'copyright', CURRENT_TIMESTAMP - interval '5 days', 'v1:explain', 'Recovery email fixture', 'v1'
      FROM unnest($1::uuid[]) AS t(id)`,
    [emailNotices],
  )
  await write(
    `/* seedRec:emailSubs */ INSERT INTO copyright_notice_submissions
      (id, copyright_notice_id, kind, received_at, source_kind, body_ciphertext)
      SELECT id, notice_id, 'notice', CURRENT_TIMESTAMP - interval '5 days', 'email', 'v1:explain'
      FROM unnest($1::uuid[], $2::uuid[]) AS t(id, notice_id)`,
    [emailSubs, emailNotices],
  )
  await write(
    `/* seedRec:storage */ INSERT INTO copyright_notice_storage_objects (id, storage_key)
      SELECT id, 'explain-rec/' || id::text FROM unnest($1::uuid[]) AS t(id)`,
    [emailReceipts],
  )
  await write(
    `/* seedRec:receipts */ INSERT INTO copyright_notice_email_intake_receipts
      (id, amazon_ses_message_id, raw_byte_size, raw_sha256, raw_storage_key_sha256, review_decision,
        reviewed_at, reviewed_by_id, review_rationale_ciphertext, review_retirement_check_at)
      SELECT id, 'explain-rec-' || id::text, 1024, sha256(uuid_send(id)), sha256(uuid_send(id)), 'approved',
        CURRENT_TIMESTAMP - interval '4 days', $2::uuid, 'v1:rat', CURRENT_TIMESTAMP + interval '30 days'
      FROM unnest($1::uuid[]) AS t(id)`,
    [emailReceipts, seedUser.id],
  )
  await write(
    `/* seedRec:emailIntakes */ INSERT INTO copyright_notice_email_intakes
      (id, amazon_ses_message_id, received_at, raw_storage_object_id, raw_sha256, raw_media_type_id,
        raw_byte_size, spf_verdict, dkim_verdict, dmarc_verdict, spam_verdict, virus_verdict)
      SELECT id, 'explain-rec-' || id::text, CURRENT_TIMESTAMP - interval '5 days', id, sha256(uuid_send(id)),
        $2::bigint, 1024, 'pass', 'pass', 'pass', 'pass', 'pass'
      FROM unnest($1::uuid[]) AS t(id)`,
    [emailReceipts, mediaTypeId],
  )
  await write(
    `/* seedRec:emailLinks */ INSERT INTO copyright_notice_email_intake_notice_links
      (id, copyright_notice_email_intake_id, copyright_notice_id, link_kind)
      SELECT id, receipt_id, notice_id, 'initial'
      FROM unnest($1::uuid[], $2::uuid[], $3::uuid[]) AS t(id, receipt_id, notice_id)`,
    [emailLinks, emailReceipts, emailNotices],
  )
  await write(
    `/* seedRec:extraStaff */ INSERT INTO copyright_notice_submissions
      (id, copyright_notice_id, kind, received_at, source_kind, body_ciphertext)
      SELECT id, notice_id, 'notice', CURRENT_TIMESTAMP - interval '4 days', 'staff', 'v1:explain'
      FROM unnest($1::uuid[], $2::uuid[]) AS t(id, notice_id)`,
    [
      extraStaffSubs,
      emailNotices.slice(
        RECOVERY_ASSESSED_PER_ARM,
        RECOVERY_ASSESSED_PER_ARM + RECOVERY_EXTRA_STAFF,
      ),
    ],
  )
  const assessedIds = [...formAssessIds, ...emailAssessIds]
  const assessedNotices = [
    ...formNotices.slice(0, RECOVERY_ASSESSED_PER_ARM),
    ...emailNotices.slice(0, RECOVERY_ASSESSED_PER_ARM),
  ]
  const assessedSubs = [
    ...formSubs.slice(0, RECOVERY_ASSESSED_PER_ARM),
    ...emailSubs.slice(0, RECOVERY_ASSESSED_PER_ARM),
  ]
  await write(
    `/* seedRec:assessIds */ INSERT INTO copyright_notice_submission_assessment_identities
      (id, copyright_notice_id, copyright_notice_submission_id)
      SELECT id, notice_id, sub_id
      FROM unnest($1::uuid[], $2::uuid[], $3::uuid[]) AS t(id, notice_id, sub_id)`,
    [assessedIds, assessedNotices, assessedSubs],
  )
  await write(
    `/* seedRec:assessUpdate */ UPDATE copyright_notice_submissions s
      SET current_assessment_identity_id = a.id, current_assessment_is_substantially_compliant = true,
        current_assessed_at = CURRENT_TIMESTAMP, current_assessed_by_id = $3::uuid
      FROM unnest($1::uuid[], $2::uuid[]) AS a(id, sub_id)
      WHERE s.id = a.sub_id`,
    [assessedIds, assessedSubs, seedUser.id],
  )
  await write(`/* analyzeCopyrightDecisionRecovery */
    ANALYZE copyright_notices, copyright_notice_submissions, copyright_notice_form_intakes,
      copyright_notice_form_intake_reviews, copyright_notice_email_intake_receipts,
      copyright_notice_email_intake_notice_links`)

  const unassessedSubmissionIds = [
    ...formSubs.slice(RECOVERY_ASSESSED_PER_ARM),
    ...emailSubs.slice(RECOVERY_ASSESSED_PER_ARM),
    ...extraStaffSubs,
  ].toSorted()

  const cleanup = async () => {
    await write(
      `/* cleanupCopyrightDecisionRecovery:retire */
      WITH remaining AS (
        SELECT id, copyright_notice_id FROM copyright_notice_submissions
        WHERE id = ANY($1::uuid[]) AND current_assessment_identity_id IS NULL
      ), identities AS (
        INSERT INTO copyright_notice_submission_assessment_identities (copyright_notice_id, copyright_notice_submission_id)
        SELECT copyright_notice_id, id FROM remaining
        RETURNING id, copyright_notice_submission_id
      )
      UPDATE copyright_notice_submissions s
      SET current_assessment_identity_id = i.id, current_assessment_is_substantially_compliant = true,
        current_assessed_at = CURRENT_TIMESTAMP, current_assessed_by_id = $2::uuid
      FROM identities i WHERE s.id = i.copyright_notice_submission_id`,
      [unassessedSubmissionIds, seedUser.id],
    )
  }

  return {
    unassessedSubmissionIds,
    seededRows: {
      copyright_notice_submissions: perArm * 2 + RECOVERY_EXTRA_STAFF,
      copyright_notice_form_intakes: perArm,
      copyright_notice_form_intake_reviews: perArm,
      copyright_notice_email_intake_receipts: perArm,
      copyright_notice_email_intake_notice_links: perArm,
    },
    cleanup,
  }
}
