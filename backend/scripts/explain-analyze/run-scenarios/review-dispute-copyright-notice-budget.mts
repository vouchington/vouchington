import assert from 'node:assert/strict'
import { beginTransaction, type TransactionQuery } from '@data-stores/psql'
import { getMinUuidv7ForDate } from '@modules/utils'
import { listReviewDisputeCopyrightNotices } from '@services/data-retention/cleanup-review-dispute-notices'
import { insertTestPost } from '@voucha/test-helpers/entities/posts'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import { seedUuid } from '../seed-data/common.mts'

const TARGET_COUNT = 1_000
const BUDGET = 1
const TARGET_RELATION = 'copyright_notice_targets'
const SCENARIO = 'review-dispute-copyright-notice-budget'

export async function captureDisputeCopyrightNoticeBudget(topicId: string): Promise<void> {
  await using query = await beginTransaction()
  const now = new Date('2020-01-01T00:00:00Z')
  const old = new Date('2010-01-01T00:00:00Z')
  const userId = seedUuid(0, '01')
  const postId = await insertTestPost(
    {
      title: 'Dispute notice budget',
      slug: 'explain-dispute-notice-budget',
      markdown: 'EXPLAIN notice discovery fixture',
      postType: 'review',
      createdById: userId,
    },
    { query },
  )
  await seedCopyrightTargets(query, postId, userId, old)
  const changeId = getMinUuidv7ForDate(old)
  const cutoffId = getMinUuidv7ForDate(new Date('2017-01-01T00:00:00Z'))
  await query(
    `/* seedDisputeNoticeBudgetHistory */
     WITH dispute AS (
       INSERT INTO review_disputes (post_id, topic_id, disputed_rating, disputant_user_id,
         reason, claim_text, resolved_at, resolution_action)
       VALUES ($1, $2, 3, $3, 'other', 'EXPLAIN notice budget', $4, 'no_action')
       RETURNING id
     )
     INSERT INTO review_dispute_lifecycle_changes (id, review_dispute_id, change_type)
     SELECT $5::uuid, id, 'edit' FROM dispute`,
    [postId, topicId, userId, old, changeId],
  )
  await query('/* analyzeDisputeNoticeBudgetTargets */ ANALYZE copyright_notice_targets')
  registerScenarioContract(SCENARIO, {
    seededRows: { [TARGET_RELATION]: TARGET_COUNT },
    expectations: [
      { kind: 'usesIndexes', indexes: ['idx_copyright_notice_targets__placement'] },
      { kind: 'maxProcessedRows', relation: TARGET_RELATION, max: BUDGET + 1 },
    ],
  })
  await runAndCapture(
    SCENARIO,
    async () => {
      const rows = await listReviewDisputeCopyrightNotices(query, [changeId], cutoffId, now, BUDGET)
      assert.equal(rows.length, 1)
      assert.equal(rows[0]?.overflow, true)
      assert.equal(rows[0]?.notice_ids.length, BUDGET + 1)
    },
    undefined,
    'listReviewDisputeCopyrightNotices',
    { transaction: query },
  )
  // Roll back the immutable fixtures on disposal. Other scenarios share this database.
}

async function seedCopyrightTargets(
  query: TransactionQuery,
  postId: string,
  userId: string,
  old: Date,
): Promise<void> {
  await query(
    `/* seedDisputeNoticeBudgetTargets */
     WITH image AS (
       INSERT INTO retained_image_identities (id, created_by_id) VALUES (uuidv7(), $2) RETURNING id
     ), binding AS (
       INSERT INTO retained_image_placement_bindings (placement_id, image_id, binding_family)
       SELECT uuidv7(), id, 'post' FROM image RETURNING placement_id, image_id
     ), media AS (
       INSERT INTO media_placements (id, revision)
       SELECT placement_id, $4::int FROM binding RETURNING id
     ), placement AS (
       INSERT INTO image_placements (placement_id, post_id, image_id)
       SELECT media.id, $1, binding.image_id FROM media JOIN binding ON binding.placement_id = media.id
       RETURNING placement_id
     ), notice AS (
       INSERT INTO copyright_notices (jurisdiction, legal_basis, received_at, last_legal_activity_at,
         claimant_contact_ciphertext, work_description, policy_version)
       VALUES ('us_dmca', 'copyright', $3, $3, 'synthetic-ciphertext', 'EXPLAIN notice budget', 'explain')
       RETURNING id
     )
     INSERT INTO copyright_notice_targets (copyright_notice_id, placement_id, placement_revision, hosted_use_url)
     SELECT notice.id, placement.placement_id, revision, 'https://example.invalid/explain-notice-budget'
     FROM notice CROSS JOIN placement CROSS JOIN generate_series(1, $4::int) AS revisions(revision)`,
    [postId, userId, old, TARGET_COUNT],
  )
}
