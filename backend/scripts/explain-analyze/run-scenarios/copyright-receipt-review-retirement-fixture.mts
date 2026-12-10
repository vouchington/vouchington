import assert from 'node:assert/strict'
import { beginTransaction, write, type TransactionQuery } from '@data-stores/psql'
import { runWithCapturedQueries } from '@data-stores/psql/query-capture'
import { retireCopyrightReceiptReviewPage } from '@services/copyright-notices/retention-receipt-reviews'
import sql from 'sql-template-strings'
import { seedUser } from '../run-support.mts'
import { timeSeed } from '../seed-diagnostics.mts'
import { seedUuidAtTimestamp } from '../seed-data/common.mts'

const slotStepMs = 60_000
const receiptRelation = 'copyright_notice_email_intakes'
export const reviewedRecommendationRelation =
  'copyright_notice_email_intake_recommendation_identities'
export const receiptReviewHistoryRelation = 'copyright_notice_email_intake_reviews'

export function makeOldCandidates(timestamp: number, count: number, oldStride: number) {
  const reviewedBaseMs = timestamp + count * oldStride * slotStepMs + 86_400_000
  const holdBaseMs = reviewedBaseMs + 86_400_000
  return Array.from({ length: count }, (_, index) => {
    const slot = index * oldStride
    const pageIndex = index === count - 1 ? 2 : index % 2
    const positionInPage = Math.floor(index / 2)
    const holdState = index === count - 1 ? 0 : positionInPage % 4
    return {
      id: seedUuidAtTimestamp(timestamp + slot * slotStepMs, slot),
      holdId: holdState === 3 ? null : seedUuidAtTimestamp(holdBaseMs + slot * slotStepMs, slot),
      holdState,
      pageIndex,
      reviewedAt: new Date(reviewedBaseMs + pageIndex * slotStepMs),
    }
  })
}

export function seedReviewedRecommendations(receiptIds: readonly string[]) {
  return timeSeed(
    'seedReviewedRecommendations',
    [receiptRelation, reviewedRecommendationRelation],
    async () => {
      await write(`/* analyzeCopyrightReceiptReviewSeed */ ANALYZE ${receiptRelation}`)
      return write(sql`/* seedCopyrightReceiptReviewedRecommendationCapacity */
    INSERT INTO copyright_notice_email_intake_recommendation_identities (
      id, copyright_notice_email_intake_id, input_sha256, prompt_version, model,
      structured_output_ciphertext, completed_at, is_retained_for_review
    )
    SELECT id, id, sha256(uuid_send(id)), 'explain-reviewed-v1', 'explain-model',
      'v1:fixture', CURRENT_TIMESTAMP, true
    FROM unnest(${receiptIds}::uuid[]) AS fixture(id)`)
    },
  )
}

/** Replay receipts and their protected holds cannot be deleted. Defer only owned due fixtures. */
export async function deferDueReviews(oldIds: readonly string[]): Promise<void> {
  await using transaction = await beginTransaction()
  await transaction(sql`/* enableCopyrightReceiptCapacityCleanup */
    SELECT set_config('app.copyright_receipt_review_retirement', 'on', true)`)
  await transaction(sql`/* deferCopyrightReceiptCapacityCleanup */
    UPDATE copyright_notice_email_intakes
    SET review_retirement_check_at = CURRENT_TIMESTAMP + interval '1 day'
    WHERE id = ANY(${oldIds}::uuid[]) AND review_decision IS NOT NULL
      AND review_retirement_check_at < CURRENT_TIMESTAMP + interval '1 day'`)
  await transaction.commit()
}

export function makeRecentIds(timestamp: number, oldCount: number, oldStride: number) {
  const lastOldSlot = (oldCount - 1) * oldStride
  const ids: string[] = []
  for (let slot = 1; slot < lastOldSlot; slot += 1) {
    if (slot % oldStride !== 0) ids.push(seedUuidAtTimestamp(timestamp + slot * slotStepMs, slot))
  }
  return ids
}

export type Candidate = ReturnType<typeof makeOldCandidates>[number]

export function countExpiredHolds(candidates: readonly Candidate[]): number {
  return candidates.filter(candidate => candidate.holdState === 0).length
}

export function seedHolds(
  candidates: readonly Candidate[],
  recentIds: string[],
  recentTimestamp: number,
  cutoff: Date,
) {
  const holds = candidates.filter(candidate => candidate.holdId !== null)
  return timeSeed('seedHolds', ['copyright_email_receipt_preservation_holds'], () =>
    write(sql`/* seedCopyrightReceiptHoldCapacity */
    INSERT INTO copyright_email_receipt_preservation_holds
      (id, copyright_notice_email_intake_id, kind, placed_by_id, released_at, released_by_id)
    SELECT hold_id, receipt_id, 'court_request', ${seedUser.id}::uuid, released_at,
      CASE WHEN released_at IS NOT NULL THEN ${seedUser.id}::uuid END
    FROM (
      SELECT hold_id, receipt_id, CASE state
        WHEN 0 THEN ${cutoff}::timestamptz
        WHEN 2 THEN CURRENT_TIMESTAMP - interval '1 month'
      END AS released_at
      FROM unnest(${holds.map(hold => hold.holdId)}::uuid[], ${holds.map(hold => hold.id)}::uuid[],
        ${holds.map(hold => hold.holdState)}::int[]) AS old(hold_id, receipt_id, state)
      UNION ALL
      SELECT hold_id, receipt_id, NULL::timestamptz
      FROM unnest(${recentIds.map((_, index) => seedUuidAtTimestamp(recentTimestamp, index))}::uuid[],
        ${recentIds}::uuid[]) AS recent(hold_id, receipt_id)
    ) AS fixture`),
  )
}

export async function verifyReceiptRetirementPage(input: {
  pageSize: number
  candidateBefore: Date
  observed: readonly Candidate[]
  retired: readonly Candidate[]
  scanned: readonly Candidate[]
  retiredOnPage: number
}): Promise<void> {
  await using transaction = await beginTransaction()
  const result = await retireCopyrightReceiptReviewPage(
    transaction,
    input.pageSize,
    input.candidateBefore,
  )
  assert.deepEqual(result, { scanned: input.pageSize, retired: input.retiredOnPage })
  await runWithCapturedQueries(() =>
    inspectOutcome(transaction, input.observed, input.retired, input.scanned),
  )
  // Leave the same rows available for both EXPLAIN replays.
  await transaction.rollback()
}

async function inspectOutcome(
  query: TransactionQuery,
  observed: readonly Candidate[],
  retired: readonly Candidate[],
  scanned: readonly Candidate[],
) {
  const retiredIds = new Set(retired.map(candidate => candidate.id))
  const scannedIds = new Set(scanned.map(candidate => candidate.id))
  const observedIds = observed.map(candidate => candidate.id)
  const { rows: reviews } = await query(sql`/* inspectCopyrightReceiptReviewCapacity */
    SELECT id, review_decision AS decision, reviewed_at IS NULL AS "reviewTimeCleared",
      reviewed_by_id AS reviewer, review_rationale_ciphertext AS rationale,
      review_retirement_check_at > CURRENT_TIMESTAMP AS deferred
    FROM copyright_notice_email_intakes WHERE id = ANY(${observedIds}::uuid[]) ORDER BY id`)
  assert.deepEqual(
    reviews,
    observed.map(({ id }) => ({
      id,
      decision: retiredIds.has(id) ? null : 'rejected',
      reviewTimeCleared: retiredIds.has(id),
      reviewer: retiredIds.has(id) ? null : seedUser.id,
      rationale: retiredIds.has(id) ? null : 'v1:fixture',
      deferred: !retiredIds.has(id) && scannedIds.has(id),
    })),
  )
  const { rows: holds } = await query<{ id: string }>(sql`/* inspectCopyrightReceiptHoldCapacity */
    SELECT id FROM copyright_email_receipt_preservation_holds
    WHERE copyright_notice_email_intake_id = ANY(${observedIds}::uuid[]) ORDER BY id`)
  assert.deepEqual(
    holds.map(hold => hold.id),
    observed.flatMap(candidate =>
      candidate.holdId !== null && !retiredIds.has(candidate.id) ? [candidate.holdId] : [],
    ),
  )
  const { rows: evidence } = await query<{
    id: string
  }>(sql`/* inspectCopyrightReviewedRecommendations */
    SELECT copyright_notice_email_intake_id AS id
    FROM copyright_notice_email_intake_recommendation_identities
    WHERE copyright_notice_email_intake_id = ANY(${observedIds}::uuid[]) AND is_retained_for_review
    ORDER BY copyright_notice_email_intake_id`)
  assert.deepEqual(
    evidence.map(row => row.id),
    observedIds.filter(id => !retiredIds.has(id)),
  )
  const { rows: history } = await query<{
    id: string
  }>(sql`/* inspectCopyrightReceiptReviewHistory */
    SELECT copyright_notice_email_intake_id AS id
    FROM copyright_notice_email_intake_reviews
    WHERE copyright_notice_email_intake_id = ANY(${observedIds}::uuid[])
      AND id < fn_min_uuidv7(CURRENT_TIMESTAMP)
    ORDER BY copyright_notice_email_intake_id`)
  assert.deepEqual(
    history.map(row => row.id),
    observedIds.filter(id => !retiredIds.has(id)),
  )
}
