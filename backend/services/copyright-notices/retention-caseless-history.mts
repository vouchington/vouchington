import { beginBoundedTransaction } from '@data-stores/psql'
import sql from 'sql-template-strings'

/** One bounded page per family. The monthly case-purge admission owns this sweep. */
export async function retireCopyrightCaselessHistory(limit: number): Promise<void> {
  await retireRepeatInfringerReviewPage(limit)
  await retireCaselessLifecyclePage(limit)
}

async function retireRepeatInfringerReviewPage(limit: number): Promise<void> {
  await using query = await beginBoundedTransaction({
    connectionTimeoutMs: 5_000,
    statementTimeoutMs: 20_000,
  })
  const { rows } = await query<{ id: string; account_user_id: string }>(sql`
    /* selectExpiredCopyrightRepeatReviews */
    SELECT id, account_user_id FROM copyright_repeat_infringer_reviews
    WHERE id < fn_min_uuidv7(CURRENT_TIMESTAMP)
      AND outcome_at <= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC' - interval '6 years') AT TIME ZONE 'UTC'
      AND fn_copyright_repeat_review_retirement_eligible(id, account_user_id, outcome_at)
    ORDER BY outcome_at, id LIMIT ${limit}`)
  if (rows.length === 0) return
  // lock-reason: prevent account preservation from racing review retirement; writer: account hold placement.
  // ast-grep-ignore: no-three-sequential-awaits -- Lock the accounts, then enable and perform the guarded delete on the same transaction client.
  await query(sql`/* lockCopyrightReviewRetirementAccounts */
    SELECT id FROM users
    WHERE id = ANY(${rows.map(row => row.account_user_id)}::uuid[])
    ORDER BY id FOR SHARE`)
  await query(sql`/* enableCopyrightRepeatReviewRetirement */
    SET LOCAL app.copyright_repeat_review_retirement = 'on'`)
  await query(sql`/* deleteExpiredCopyrightRepeatReviews */
    DELETE FROM copyright_repeat_infringer_reviews
    WHERE id = ANY(${rows.map(row => row.id)}::uuid[])
      AND fn_copyright_repeat_review_retirement_eligible(id, account_user_id, outcome_at)`)
  await query.commit()
}

async function retireCaselessLifecyclePage(limit: number): Promise<void> {
  await using query = await beginBoundedTransaction({
    connectionTimeoutMs: 5_000,
    statementTimeoutMs: 20_000,
  })
  const { rows } = await query<{ id: string; intake_id: string }>(sql`
    /* selectExpiredCaselessCopyrightLifecycle */
    SELECT change.id, delivery.copyright_notice_email_intake_id AS intake_id
    FROM copyright_notice_lifecycle_changes change
    JOIN copyright_notice_delivery_work_items delivery
      ON delivery.id = change.copyright_notice_delivery_work_item_id
    WHERE change.copyright_notice_id IS NULL
      AND change.id < fn_min_uuidv7((CURRENT_TIMESTAMP AT TIME ZONE 'UTC' - interval '6 years') AT TIME ZONE 'UTC')
      AND fn_copyright_caseless_lifecycle_retirement_eligible(change.id, delivery.id)
    ORDER BY change.id LIMIT ${limit}`)
  if (rows.length === 0) return
  // lock-reason: prevent an intake hold or association from racing caseless history retirement.
  // ast-grep-ignore: no-three-sequential-awaits -- Lock the intakes, then enable and perform the guarded delete on the same transaction client.
  await query(sql`/* lockCaselessCopyrightLifecycleIntakes */
    SELECT id FROM copyright_notice_email_intakes
    WHERE id = ANY(${rows.map(row => row.intake_id)}::uuid[])
    ORDER BY id FOR UPDATE`)
  await query(sql`/* enableCaselessCopyrightLifecycleRetirement */
    SET LOCAL app.copyright_caseless_lifecycle_retirement = 'on'`)
  await query(sql`/* deleteExpiredCaselessCopyrightLifecycle */
    DELETE FROM copyright_notice_lifecycle_changes
    WHERE id = ANY(${rows.map(row => row.id)}::uuid[]) AND copyright_notice_id IS NULL
      AND fn_copyright_caseless_lifecycle_retirement_eligible(id, copyright_notice_delivery_work_item_id)`)
  await query.commit()
}
