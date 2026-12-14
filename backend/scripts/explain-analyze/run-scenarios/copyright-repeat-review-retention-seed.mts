import assert from 'node:assert/strict'
import { beginTransaction } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { seedUser } from '../run-support.mts'
import { seedUuidAtTimestamp } from '../seed-data/common.mts'

const STEP_MS = 60_000
const OLD_EPOCH = Date.UTC(2000, 0, 1)
const RECENT_EPOCH = Date.UTC(2002, 0, 1)

export type CaselessSeedCounts = {
  oldCount: number
  recentCount: number
  protectedFirstPage: number
  protectedSecondPage: number
  restoreDeleted: () => Promise<void>
}

export async function seedRepeatReviewRetentionCorpus(
  pageSize: number,
): Promise<CaselessSeedCounts> {
  const oldCount = pageSize * 2 + 1
  const recentCount = pageSize * 40
  const oldIds = Array.from({ length: oldCount }, (_, i) =>
    seedUuidAtTimestamp(OLD_EPOCH + i * STEP_MS, i + 1),
  )
  const oldDates = Array.from({ length: oldCount }, (_, i) => new Date(OLD_EPOCH + i * STEP_MS))
  const recentIds = Array.from({ length: recentCount }, (_, i) =>
    seedUuidAtTimestamp(RECENT_EPOCH + i * STEP_MS, i + 1),
  )
  const recentDates = Array.from(
    { length: recentCount },
    (_, i) => new Date(RECENT_EPOCH + i * STEP_MS),
  )

  const userIds = oldIds.map((_, i) => seedUuidAtTimestamp(OLD_EPOCH + i * 1_000, 100_000 + i))
  const allIds = [...oldIds, ...recentIds]
  const allUsers = [...userIds, ...recentIds.map(() => seedUser.id)]
  const allDates = [...oldDates, ...recentDates]

  // Protect 1 in 4 expired reviews across the three guard paths (current state, audit rationale, user hold).
  const currentStateReviews: number[] = []
  const auditReviews: number[] = []
  const heldUsers: number[] = []
  let protectedFirstPage = 0
  let protectedSecondPage = 0
  for (let i = 0; i < oldCount; i++) {
    if (i % 4 !== 0) continue
    if (i < pageSize) protectedFirstPage += 1
    else if (i < pageSize * 2) protectedSecondPage += 1
    if (i % 12 === 0) currentStateReviews.push(i)
    else if (i % 12 === 4) auditReviews.push(i)
    else heldUsers.push(i)
  }

  await using query = await beginTransaction()
  await query(sql`/* seedRepeatReviewUsers */
    INSERT INTO users (id, username)
    SELECT id, 'explrr_' || ordinal::text
    FROM unnest(${userIds}::uuid[]) WITH ORDINALITY AS u(id, ordinal)`)

  const inserted = await query(sql`/* seedRepeatReviewCorpus */
    INSERT INTO copyright_repeat_infringer_reviews (
      id, account_user_id, opened_at, outcome, outcome_at, outcome_by_id, rationale_ciphertext
    )
    SELECT id, account_user_id, decided_at, 'no_action', decided_at, ${seedUser.id}, 'v1:explain'
    FROM unnest(${allIds}::uuid[], ${allUsers}::uuid[], ${allDates}::timestamptz[])
      AS fixture(id, account_user_id, decided_at)`)
  assert.equal(inserted.rowCount, allIds.length)

  await query(sql`/* seedRepeatReviewCurrentStates */
    INSERT INTO copyright_repeat_infringer_account_states (
      account_user_id, current_decided_review_identity_id, current_outcome, current_outcome_at,
      current_outcome_by_id, current_outcome_rationale_ciphertext
    )
    SELECT account_user_id, review_id, 'no_action', decided_at, ${seedUser.id}, 'v1:explain'
    FROM unnest(
      ${currentStateReviews.map(i => userIds[i]!)}::uuid[],
      ${currentStateReviews.map(i => oldIds[i]!)}::uuid[],
      ${currentStateReviews.map(i => oldDates[i]!)}::timestamptz[]
    ) AS s(account_user_id, review_id, decided_at)`)

  await query(sql`/* seedRepeatReviewAuditRationales */
    INSERT INTO copyright_decision_rationales (
      copyright_repeat_infringer_review_id, recorded_by_id, tool_name, rationale_ciphertext
    )
    SELECT review_id, ${seedUser.id}, 'record_copyright_repeat_infringer_review_outcome', 'v1:explain'
    FROM unnest(${auditReviews.map(i => oldIds[i]!)}::uuid[]) AS a(review_id)`)

  await query(sql`/* seedRepeatReviewUserHolds */
    INSERT INTO user_legal_preservation_holds (account_user_id, placed_by_id, reference_ciphertext)
    SELECT account_user_id, ${seedUser.id}, 'v1:explain'
    FROM unnest(${heldUsers.map(i => userIds[i]!)}::uuid[]) AS h(account_user_id)`)

  await query(
    '/* analyzeRepeatReviewRetention */ ANALYZE copyright_repeat_infringer_reviews, copyright_repeat_infringer_account_states, copyright_decision_rationales, user_legal_preservation_holds, users',
  )
  await query.commit()

  const restoreDeleted = async () => {
    await using tx = await beginTransaction()
    await tx(sql`/* restoreRepeatReviewExplainRows */
      INSERT INTO copyright_repeat_infringer_reviews (
        id, account_user_id, opened_at, outcome, outcome_at, outcome_by_id, rationale_ciphertext
      )
      SELECT id, account_user_id, decided_at, 'no_action', decided_at, ${seedUser.id}, 'v1:explain'
      FROM unnest(${oldIds}::uuid[], ${userIds}::uuid[], ${oldDates}::timestamptz[])
        AS fixture(id, account_user_id, decided_at)
      ON CONFLICT (id) DO NOTHING`)
    await tx('/* analyzeRestoredRepeatReviewRows */ ANALYZE copyright_repeat_infringer_reviews')
    await tx.commit()
  }

  return { oldCount, recentCount, protectedFirstPage, protectedSecondPage, restoreDeleted }
}
