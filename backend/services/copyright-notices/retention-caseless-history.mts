import { beginBoundedTransaction } from '@data-stores/psql'
import type { CopyrightHistoryCursor, CopyrightHistorySweep } from '@queues/psql/types'
import sql from 'sql-template-strings'

type PageResult = { scanned: number; retired: number; next?: CopyrightHistoryCursor }

/** Applies the page cap before checking protective references and advances over protected rows. */
export function retireCopyrightCaselessHistoryPage(
  sweep: CopyrightHistorySweep,
  limit: number,
): Promise<PageResult> {
  if (!Number.isInteger(limit) || limit < 1 || limit > 5_000)
    throw new RangeError('Copyright history page size must be between 1 and 5,000')
  return sweep.family === 'repeatReviews'
    ? retireRepeatInfringerReviewPage(sweep, limit)
    : retireCaselessLifecyclePage(sweep, limit)
}

async function retireRepeatInfringerReviewPage(
  { before, after }: CopyrightHistorySweep,
  limit: number,
): Promise<PageResult> {
  const cursor = after?.outcomeAt
    ? sql`AND (outcome_at, id) > (${after.outcomeAt}::timestamptz, ${after.id}::uuid)`
    : sql``
  await using query = await beginBoundedTransaction({
    connectionTimeoutMs: 5_000,
    statementTimeoutMs: 20_000,
  })
  const { rows } = await query<{ id: string; account_user_id: string; outcome_at: string }>(
    sql`/* selectExpiredCopyrightRepeatReviews */
    SELECT id, account_user_id, outcome_at::text AS outcome_at
    FROM copyright_repeat_infringer_reviews
    WHERE id < fn_min_uuidv7(${before}::timestamptz)
      AND outcome_at <= ((${before}::timestamptz AT TIME ZONE 'UTC') - interval '6 years') AT TIME ZONE 'UTC' `
      .append(cursor)
      .append(sql` ORDER BY copyright_repeat_infringer_reviews.outcome_at, id LIMIT ${limit}`),
  )
  const last = rows.at(-1)
  if (!last) return { scanned: 0, retired: 0 }
  // lock-reason: prevents: deleting review history under a new hold; writer: account hold placement.
  // ast-grep-ignore: no-three-sequential-awaits -- Lock the accounts, then enable and perform the guarded delete on the same transaction client.
  await query(sql`/* lockCopyrightReviewRetirementAccounts */
    SELECT id FROM users
    WHERE id = ANY(${rows.map(row => row.account_user_id)}::uuid[])
    ORDER BY id FOR SHARE`)
  await query(sql`/* enableCopyrightRepeatReviewRetirement */
    SET LOCAL app.copyright_repeat_review_retirement = 'on'`)
  const { rowCount } = await query(sql`/* deleteExpiredCopyrightRepeatReviews */
    DELETE FROM copyright_repeat_infringer_reviews
    WHERE id = ANY(${rows.map(row => row.id)}::uuid[])
      AND fn_copyright_repeat_review_retirement_eligible(id, account_user_id, outcome_at)
    RETURNING id`)
  await query.commit()
  return {
    scanned: rows.length,
    retired: rowCount ?? 0,
    ...(rows.length === limit ? { next: { id: last.id, outcomeAt: last.outcome_at } } : {}),
  }
}

async function retireCaselessLifecyclePage(
  { before, after }: CopyrightHistorySweep,
  limit: number,
): Promise<PageResult> {
  const cursor = after ? sql`AND id > ${after.id}::uuid` : sql``
  await using query = await beginBoundedTransaction({
    connectionTimeoutMs: 5_000,
    statementTimeoutMs: 20_000,
  })
  const { rows } = await query<{ id: string; intake_id: string | null }>(
    sql`/* selectExpiredCaselessCopyrightLifecycle */
    WITH page AS MATERIALIZED (
      SELECT id, copyright_notice_delivery_work_item_id
      FROM copyright_notice_lifecycle_changes
      WHERE copyright_notice_id IS NULL
        AND id < fn_min_uuidv7(((${before}::timestamptz AT TIME ZONE 'UTC') - interval '6 years') AT TIME ZONE 'UTC') `.append(
      cursor,
    ).append(sql` ORDER BY id LIMIT ${limit}
    )
    SELECT page.id, delivery.copyright_notice_email_intake_id AS intake_id
    FROM page
    LEFT JOIN LATERAL (
      SELECT copyright_notice_email_intake_id
      FROM copyright_notice_delivery_work_items
      WHERE id = page.copyright_notice_delivery_work_item_id
      LIMIT 1
    ) delivery ON true
    ORDER BY page.id`),
  )
  const last = rows.at(-1)
  if (!last) return { scanned: 0, retired: 0 }
  // lock-reason: prevents: retiring newly protected history; writer: intake hold placement or case association.
  // ast-grep-ignore: no-three-sequential-awaits -- Lock the intakes, then enable and perform the guarded delete on the same transaction client.
  await query(sql`/* lockCaselessCopyrightLifecycleIntakes */
    SELECT id FROM copyright_notice_email_intakes
    WHERE id = ANY(${rows.map(row => row.intake_id)}::uuid[])
    ORDER BY id FOR SHARE`)
  await query(sql`/* enableCaselessCopyrightLifecycleRetirement */
    SET LOCAL app.copyright_caseless_lifecycle_retirement = 'on'`)
  const { rowCount } = await query(sql`/* deleteExpiredCaselessCopyrightLifecycle */
    DELETE FROM copyright_notice_lifecycle_changes
    WHERE id = ANY(${rows.map(row => row.id)}::uuid[]) AND copyright_notice_id IS NULL
      AND EXISTS (
        SELECT 1 FROM fn_copyright_caseless_lifecycle_retirement_eligible(
          copyright_notice_lifecycle_changes.id,
          copyright_notice_lifecycle_changes.copyright_notice_delivery_work_item_id
        )
      )
    RETURNING id`)
  await query.commit()
  return {
    scanned: rows.length,
    retired: rowCount ?? 0,
    ...(rows.length === limit ? { next: { id: last.id } } : {}),
  }
}
