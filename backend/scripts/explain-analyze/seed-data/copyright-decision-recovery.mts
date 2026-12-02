import { randomInt } from 'node:crypto'
import type { TransactionQuery } from '@data-stores/psql'
import { upsertMediaTypes } from '@services/urls/media-types'
import { seedUser } from '../run-support.mts'
import { seedUuidAtTimestamp } from './common.mts'
export const RECOVERY_ANALYZE_SQL = `/* analyzeCopyrightDecisionRecovery */
  ANALYZE copyright_notices, copyright_notice_submissions, copyright_notice_form_intakes,
    copyright_notice_form_intake_reviews, copyright_notice_email_intake_receipts,
    copyright_notice_email_intake_notice_links`

const RECOVERY_ASSESSED_PER_ARM = 8_000
const RECOVERY_UNASSESSED_PER_ARM = 1_500
const RECOVERY_EXTRA_STAFF = 200
const RECOVERY_EMAIL_ONLY_TAIL = 500
const RECOVERY_TAIL_FORM_STOP = 110

function makeTimestampedIds(baseMs: number, count: number, stepMs = 1, offsetMs = 0): string[] {
  return Array.from({ length: count }, (_, index) =>
    seedUuidAtTimestamp(baseMs + offsetMs + index * stepMs, index % 4096),
  )
}

export async function seedCopyrightDecisionRecovery(transaction: TransactionQuery) {
  // 1970-01-01 00:10 UTC sits strictly ahead of all other copyright seeds (1970-01-02 onward).
  const baseMs = Date.UTC(1970, 0, 1, 0, 10) + randomInt(60_000)
  const perArm = RECOVERY_ASSESSED_PER_ARM + RECOVERY_UNASSESSED_PER_ARM
  // Interleave form (even ms) and email (odd ms) IDs so unassessed rows from both arms sit
  // together at the tail behind the assessed prefix, matching chronological UUIDv7 arrival.
  const interleavedFormNotices = makeTimestampedIds(baseMs, perArm, 2, 0)
  const interleavedFormSubs = makeTimestampedIds(baseMs, perArm, 2, 0)
  const interleavedEmailNotices = makeTimestampedIds(baseMs, perArm, 2, 1)
  const interleavedEmailSubs = makeTimestampedIds(baseMs, perArm, 2, 1)
  const extraStaffSubs = makeTimestampedIds(baseMs + perArm * 2 + 100, RECOVERY_EXTRA_STAFF)
  // Small non-interleaved email-only block followed by 110 form submissions so Arm 1 probes all
  // 500 email-only rows and then stops at LIMIT 101 without walking into later shared-DB rows.
  const tailEmailNotices = makeTimestampedIds(baseMs + perArm * 2 + 500, RECOVERY_EMAIL_ONLY_TAIL)
  const tailEmailSubs = makeTimestampedIds(baseMs + perArm * 2 + 500, RECOVERY_EMAIL_ONLY_TAIL)
  const tailFormNotices = makeTimestampedIds(baseMs + perArm * 2 + 1_200, RECOVERY_TAIL_FORM_STOP)
  const tailFormSubs = makeTimestampedIds(baseMs + perArm * 2 + 1_200, RECOVERY_TAIL_FORM_STOP)
  const formNotices = [...interleavedFormNotices, ...tailFormNotices]
  const formSubs = [...interleavedFormSubs, ...tailFormSubs]
  const formIntakes = makeTimestampedIds(baseMs + 500_000, formNotices.length)
  const formReviews = makeTimestampedIds(baseMs + 600_000, formNotices.length)
  const formAssessIds = makeTimestampedIds(baseMs + 700_000, RECOVERY_ASSESSED_PER_ARM)

  const emailNotices = [...interleavedEmailNotices, ...tailEmailNotices]
  const emailSubs = [...interleavedEmailSubs, ...tailEmailSubs]
  const emailReceipts = makeTimestampedIds(baseMs + 800_000, emailNotices.length)
  const emailLinks = makeTimestampedIds(baseMs + 900_000, emailNotices.length)
  const emailAssessIds = makeTimestampedIds(baseMs + 1_000_000, RECOVERY_ASSESSED_PER_ARM)
  const mediaTypeId = await upsertMediaTypes('message/rfc822', { query: transaction })

  await transaction(
    `/* seedRec:formNotices */ INSERT INTO copyright_notices
      (id, jurisdiction, legal_basis, received_at, claimant_user_id, claimant_contact_ciphertext, work_description, policy_version)
      SELECT id, 'us_dmca', 'copyright', CURRENT_TIMESTAMP - interval '5 days', $2::uuid, 'v1:explain', 'Recovery form fixture', 'v1'
      FROM unnest($1::uuid[]) AS t(id)`,
    [formNotices, seedUser.id],
  )
  await transaction(
    `/* seedRec:formSubs */ INSERT INTO copyright_notice_submissions
      (id, copyright_notice_id, kind, received_at, source_kind, body_ciphertext, submitted_by_id)
      SELECT id, notice_id, 'notice', CURRENT_TIMESTAMP - interval '5 days', 'signed_in_form', 'v1:explain', $3::uuid
      FROM unnest($1::uuid[], $2::uuid[]) AS t(id, notice_id)`,
    [formSubs, formNotices, seedUser.id],
  )
  await transaction(
    `/* seedRec:formIntakes */ INSERT INTO copyright_notice_form_intakes
      (id, copyright_notice_id, copyright_notice_submission_id, requester_user_id, requester_identity_sha256,
        idempotency_key, request_sha256, has_good_faith_belief, has_accuracy_authority_under_penalty_of_perjury, electronic_signature_ciphertext)
      SELECT id, notice_id, sub_id, $4::uuid, sha256(uuid_send(id)), id, sha256(uuid_send(id)), true, true, 'v1:sig'
      FROM unnest($1::uuid[], $2::uuid[], $3::uuid[]) AS t(id, notice_id, sub_id)`,
    [formIntakes, formNotices, formSubs, seedUser.id],
  )
  await transaction(
    `/* seedRec:formReviews */ INSERT INTO copyright_notice_form_intake_reviews
      (id, copyright_notice_form_intake_id, is_accepted, reviewed_at, reviewed_by_id, rationale_ciphertext)
      SELECT id, intake_id, true, CURRENT_TIMESTAMP - interval '4 days', $3::uuid, 'v1:rat'
      FROM unnest($1::uuid[], $2::uuid[]) AS t(id, intake_id)`,
    [formReviews, formIntakes, seedUser.id],
  )
  await transaction(
    `/* seedRec:emailNotices */ INSERT INTO copyright_notices
      (id, jurisdiction, legal_basis, received_at, claimant_contact_ciphertext, work_description, policy_version)
      SELECT id, 'us_dmca', 'copyright', CURRENT_TIMESTAMP - interval '5 days', 'v1:explain', 'Recovery email fixture', 'v1'
      FROM unnest($1::uuid[]) AS t(id)`,
    [emailNotices],
  )
  await transaction(
    `/* seedRec:emailSubs */ INSERT INTO copyright_notice_submissions
      (id, copyright_notice_id, kind, received_at, source_kind, body_ciphertext)
      SELECT id, notice_id, 'notice', CURRENT_TIMESTAMP - interval '5 days', 'email', 'v1:explain'
      FROM unnest($1::uuid[], $2::uuid[]) AS t(id, notice_id)`,
    [emailSubs, emailNotices],
  )
  await transaction(
    `/* seedRec:storage */ INSERT INTO copyright_notice_storage_objects (id, storage_key)
      SELECT id, 'explain-rec/' || id::text FROM unnest($1::uuid[]) AS t(id)`,
    [emailReceipts],
  )
  await transaction(
    `/* seedRec:receipts */ INSERT INTO copyright_notice_email_intake_receipts
      (id, amazon_ses_message_id, raw_byte_size, raw_sha256, raw_storage_key_sha256, review_decision,
        reviewed_at, reviewed_by_id, review_rationale_ciphertext, review_retirement_check_at)
      SELECT id, 'explain-rec-' || id::text, 1024, sha256(uuid_send(id)), sha256(uuid_send(id)), 'approved',
        CURRENT_TIMESTAMP - interval '4 days', $2::uuid, 'v1:rat', CURRENT_TIMESTAMP + interval '30 days'
      FROM unnest($1::uuid[]) AS t(id)`,
    [emailReceipts, seedUser.id],
  )
  await transaction(
    `/* seedRec:emailIntakes */ INSERT INTO copyright_notice_email_intakes
      (id, amazon_ses_message_id, received_at, raw_storage_object_id, raw_sha256, raw_media_type_id,
        raw_byte_size, spf_verdict, dkim_verdict, dmarc_verdict, spam_verdict, virus_verdict)
      SELECT id, 'explain-rec-' || id::text, CURRENT_TIMESTAMP - interval '5 days', id, sha256(uuid_send(id)),
        $2::bigint, 1024, 'pass', 'pass', 'pass', 'pass', 'pass'
      FROM unnest($1::uuid[]) AS t(id)`,
    [emailReceipts, mediaTypeId],
  )
  await transaction(
    `/* seedRec:emailLinks */ INSERT INTO copyright_notice_email_intake_notice_links
      (id, copyright_notice_email_intake_id, copyright_notice_id, link_kind)
      SELECT id, receipt_id, notice_id, 'initial'
      FROM unnest($1::uuid[], $2::uuid[], $3::uuid[]) AS t(id, receipt_id, notice_id)`,
    [emailLinks, emailReceipts, emailNotices],
  )
  await transaction(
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
    ...interleavedEmailNotices.slice(0, RECOVERY_ASSESSED_PER_ARM),
  ]
  const assessedSubs = [
    ...formSubs.slice(0, RECOVERY_ASSESSED_PER_ARM),
    ...interleavedEmailSubs.slice(0, RECOVERY_ASSESSED_PER_ARM),
  ]
  await transaction(
    `/* seedRec:assessIds */ INSERT INTO copyright_notice_submission_assessment_identities
      (id, copyright_notice_id, copyright_notice_submission_id)
      SELECT id, notice_id, sub_id
      FROM unnest($1::uuid[], $2::uuid[], $3::uuid[]) AS t(id, notice_id, sub_id)`,
    [assessedIds, assessedNotices, assessedSubs],
  )
  await transaction(
    `/* seedRec:assessUpdate */ UPDATE copyright_notice_submissions s
      SET current_assessment_identity_id = a.id, current_assessment_is_substantially_compliant = true,
        current_assessed_at = CURRENT_TIMESTAMP, current_assessed_by_id = $3::uuid
      FROM unnest($1::uuid[], $2::uuid[]) AS a(id, sub_id)
      WHERE s.id = a.sub_id`,
    [assessedIds, assessedSubs, seedUser.id],
  )
  // Without fresh stats on the newly seeded 19.7k cohort, Postgres sees reltuples=0 and seq-scans.
  await transaction(RECOVERY_ANALYZE_SQL)

  const unassessedSubmissionIds = [
    ...interleavedFormSubs.slice(RECOVERY_ASSESSED_PER_ARM),
    ...interleavedEmailSubs.slice(RECOVERY_ASSESSED_PER_ARM),
    ...extraStaffSubs,
  ].toSorted()
  const emailOnlyTailCursor = extraStaffSubs.at(-1)!

  return {
    unassessedSubmissionIds,
    emailOnlyTailCursor,
    emailOnlyTailIds: tailEmailSubs,
    seededRows: {
      copyright_notice_submissions: formSubs.length + emailSubs.length + RECOVERY_EXTRA_STAFF,
      copyright_notice_form_intakes: formNotices.length,
      copyright_notice_form_intake_reviews: formNotices.length,
      copyright_notice_email_intake_receipts: emailNotices.length,
      copyright_notice_email_intake_notice_links: emailNotices.length,
    },
  }
}
