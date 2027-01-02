import type { TransactionQuery } from '@data-stores/psql'
import { seedUser } from '../run-support.mts'
import { seedUuid } from '../seed-data/common.mts'

export async function seedEntry(
  transaction: TransactionQuery,
  offset: number,
  imageId: string,
  sha256: Buffer,
) {
  const noticeId = seedUuid(2_900_001 + offset * 10, 'aa')
  const placementId = seedUuid(2_900_002 + offset * 10, 'aa')
  const targetId = seedUuid(2_900_003 + offset * 10, 'aa')
  const restrictionId = seedUuid(2_900_004 + offset * 10, 'aa')
  const entryId = seedUuid(2_900_005 + offset * 10, 'aa')
  await transaction(
    `/* seedStaydownBackfill:case */
      INSERT INTO copyright_notices
        (id, jurisdiction, legal_basis, received_at, claimant_contact_ciphertext, work_description, policy_version)
      VALUES ($1, 'us_dmca', 'copyright', CURRENT_TIMESTAMP, 'synthetic', 'EXPLAIN staydown backfill', 'explain-v1')`,
    [noticeId],
  )
  await transaction(
    `/* seedStaydownBackfill:binding */
      INSERT INTO retained_image_placement_bindings (placement_id, image_id, binding_family)
      VALUES ($1, $2, 'post')`,
    [placementId, imageId],
  )
  await transaction(
    `/* seedStaydownBackfill:placement */
      INSERT INTO media_placements (id, copyright_withheld_at) VALUES ($1, CURRENT_TIMESTAMP)`,
    [placementId],
  )
  await transaction(
    `/* seedStaydownBackfill:target */
      INSERT INTO copyright_notice_targets (id, copyright_notice_id, placement_id, placement_revision, hosted_use_url)
      VALUES ($1, $2, $3, 0, 'https://example.test/staydown-explain')`,
    [targetId, noticeId, placementId],
  )
  await transaction(
    `/* seedStaydownBackfill:submission */
      INSERT INTO copyright_notice_submissions
        (id, copyright_notice_id, kind, received_at, source_kind, body_ciphertext)
      VALUES ($1, $2, 'court_or_ccb_hold', CURRENT_TIMESTAMP, 'staff', 'synthetic-body')`,
    [restrictionId, noticeId],
  )
  await transaction(
    `/* seedStaydownBackfill:assessment */
      INSERT INTO copyright_notice_submission_assessments
        (id, copyright_notice_id, copyright_notice_submission_id, assessed_at, assessed_by_id, is_substantially_compliant)
      VALUES ($1, $2, $1, CURRENT_TIMESTAMP, $3, true)`,
    [restrictionId, noticeId, seedUser.id],
  )
  await transaction(
    `/* seedStaydownBackfill:restriction */
      INSERT INTO copyright_restrictions
        (id, copyright_notice_id, copyright_notice_target_id, copyright_notice_submission_id, imposed_at, imposed_by_id, human_reviewed_at, human_review_action, human_reviewed_by_id)
      VALUES ($1, $2, $3, $1, CURRENT_TIMESTAMP, $4, CURRENT_TIMESTAMP, 'confirm', $4)`,
    [restrictionId, noticeId, targetId, seedUser.id],
  )
  await transaction(
    `/* seedStaydownBackfill:entry */
      INSERT INTO copyright_staydown_entries (id, copyright_restriction_id, image_id, sha_256)
      VALUES ($1, $2, $3, $4)`,
    [entryId, restrictionId, imageId, sha256],
  )
  return { noticeId, entryId }
}
