import type { TransactionQuery } from '@data-stores/psql'
import { getMinUuidv7ForDate } from '@modules/utils'
import { insertTestPost } from '@voucha/test-helpers/entities/posts'
import { seedUuid } from '../seed-data/common.mts'

export const DISPUTE_SWEEP_TIME = new Date('2020-01-01T00:00:00Z')
export const DISPUTE_EXPIRY = new Date('2017-01-01T00:00:00Z')
const OLD = new Date('2010-01-01T00:00:00Z')
const USER_ID = seedUuid(0, '01')

type SeededTarget = { id: string; copyright_notice_id: string }

export async function seedDisputeCopyrightCoverage(
  query: TransactionQuery,
  topicId: string,
  {
    placements,
    targets,
    history,
    notices = 1,
  }: { placements: number; targets: number; history: number; notices?: number },
): Promise<{ ids: string[]; targets: SeededTarget[] }> {
  const postId = await insertTestPost(
    {
      title: 'Dispute notice budget',
      slug: 'explain-dispute-notice-budget',
      markdown: 'EXPLAIN notice discovery fixture',
      postType: 'review',
      createdById: USER_ID,
    },
    { query },
  )
  const ids = Array.from({ length: history }, (_, index) =>
    getMinUuidv7ForDate(new Date(OLD.getTime() + index)),
  )
  await query(
    `/* seedDisputeNoticeBudgetHistory */
     WITH dispute AS (
       INSERT INTO review_disputes (post_id, topic_id, disputed_rating, disputant_user_id,
         reason, claim_text, resolved_at, resolution_action)
       VALUES ($1, $2, 3, $3, 'other', 'EXPLAIN notice budget', $4, 'no_action')
       RETURNING id
     )
     INSERT INTO review_dispute_lifecycle_changes (id, review_dispute_id, change_type)
     SELECT change.id, dispute.id, 'edit' FROM dispute CROSS JOIN unnest($5::uuid[]) change(id)`,
    [postId, topicId, USER_ID, OLD, ids],
  )
  const { rows } = await query<{ placement_id: string }>(
    `/* seedDisputeNoticeBudgetPlacements */
     WITH image AS (
       INSERT INTO retained_image_identities (id, created_by_id)
       SELECT uuidv7(), $2 FROM generate_series(1, $3::int)
       RETURNING id
     ), binding AS (
       INSERT INTO retained_image_placement_bindings (placement_id, image_id, binding_family)
       SELECT uuidv7(), id, 'post' FROM image RETURNING placement_id, image_id
     ), media AS (
       INSERT INTO media_placements (id, revision)
       SELECT placement_id, $4::int FROM binding RETURNING id
     )
     INSERT INTO image_placements (placement_id, post_id, image_id)
     SELECT media.id, $1, binding.image_id FROM media JOIN binding ON binding.placement_id = media.id
     RETURNING placement_id`,
    [postId, USER_ID, placements, targets],
  )
  if (targets === 0) return { ids, targets: [] }
  const { rows: targetRows } = await query<SeededTarget>(
    `/* seedDisputeNoticeBudgetTargets */
     WITH notice AS (
       INSERT INTO copyright_notices (jurisdiction, legal_basis, received_at, last_legal_activity_at,
         claimant_contact_ciphertext, work_description, policy_version)
       SELECT 'us_dmca', 'copyright', $1, $1, 'synthetic-ciphertext', 'EXPLAIN notice budget', 'explain'
       FROM generate_series(1, $4::int)
       RETURNING id
     )
     INSERT INTO copyright_notice_targets (copyright_notice_id, placement_id, placement_revision, hosted_use_url)
     SELECT notice.id, $2, revision, 'https://example.invalid/explain-notice-budget'
     FROM notice CROSS JOIN generate_series(1, $3::int) AS revisions(revision)
     RETURNING id, copyright_notice_id`,
    [OLD, rows[0]!.placement_id, targets, notices],
  )
  return { ids, targets: targetRows }
}

export async function seedResolvedTargetAssessments(
  query: TransactionQuery,
  target: SeededTarget,
  count: number,
): Promise<void> {
  await query(
    `/* seedDisputeNoticeResolvedAssessments */
     WITH submission AS (
       INSERT INTO copyright_notice_submissions
         (copyright_notice_id, kind, received_at, source_kind, body_ciphertext)
       VALUES ($1, 'court_or_ccb_hold', $2, 'staff', 'synthetic-ciphertext') RETURNING id
     ), assessments AS (
       INSERT INTO copyright_notice_legal_hold_assessments (
         copyright_notice_submission_id, assessed_at, assessed_by_id, is_from_original_claimant,
         proceeding_kind, commenced_at, received_by_designated_agent_at, is_same_material, rationale_ciphertext
       )
       SELECT submission.id, $2, $3, true, 'federal_court', $2, $2, true, 'synthetic-ciphertext'
       FROM submission CROSS JOIN generate_series(1, $4::int)
       RETURNING id
     ), links AS (
       INSERT INTO copyright_notice_legal_hold_assessment_targets
         (copyright_notice_legal_hold_assessment_id, copyright_notice_target_id)
       SELECT id, $5 FROM assessments
     )
     INSERT INTO copyright_notice_legal_hold_resolutions (
       copyright_notice_legal_hold_assessment_id, resolved_at, resolved_by_id, resolution_kind, rationale_ciphertext
     )
     SELECT id, $2, $3, 'dismissed', 'synthetic-ciphertext' FROM assessments`,
    [target.copyright_notice_id, OLD, USER_ID, count, target.id],
  )
}
