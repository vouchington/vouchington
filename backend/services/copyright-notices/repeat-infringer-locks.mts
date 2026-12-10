import type { TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { copyrightPlacementPartiesSql } from '@data-stores/psql/copyright-placement-parties'

const lockedReviewAccounts = new WeakMap<TransactionQuery, { noticeId: string; ids: Set<string> }>()

function copyrightRepeatInfringerReviewAccountsSql(noticeId: string, afterId: string | null) {
  const statement = sql`
    WITH parties AS (
      SELECT party.user_id AS account_user_id
      FROM copyright_notice_targets target
      CROSS JOIN LATERAL `
  statement.append(copyrightPlacementPartiesSql('strike'))
  statement.append(sql` party
      WHERE target.copyright_notice_id = ${noticeId}
      UNION
      SELECT account_user_id FROM copyright_repeat_infringer_incidents
      WHERE copyright_notice_id = ${noticeId}
    )
    SELECT account.id AS account_user_id FROM parties
    JOIN users account ON account.id = parties.account_user_id AND account.deleted_at IS NULL
    WHERE ${afterId}::uuid IS NULL OR account.id > ${afterId}::uuid
    ORDER BY account.id LIMIT 100`)
  return statement
}

async function readCopyrightRepeatInfringerReviewAccounts(
  noticeId: string,
  query: TransactionQuery,
  lock: boolean,
): Promise<string[]> {
  let afterId: string | null = null
  const ids: string[] = []
  // no-mistakes-disable-next-line query-reached-per-item: Each distinct account page continues in user lock order.
  for (;;) {
    const page = await readCopyrightRepeatInfringerAccountPage(noticeId, afterId, query, lock) // oxlint-disable-line no-await-in-loop -- The next page continues after the previous account.
    ids.push(...page)
    if (page.length < 100) return ids
    afterId = page.at(-1)!
  }
}

async function readCopyrightRepeatInfringerAccountPage(
  noticeId: string,
  afterId: string | null,
  query: TransactionQuery,
  lock: boolean,
): Promise<string[]> {
  const page = copyrightRepeatInfringerReviewAccountsSql(noticeId, afterId)
  // lock-reason: pairs with case purge's user SHARE lock; writer: account preservation and deletion.
  const { rows } = lock
    ? await query<{ account_user_id: string }>(
        sql`/* lockCopyrightRepeatInfringerReviewAccounts */`
          .append(page)
          .append(sql` FOR NO KEY UPDATE OF account`),
      )
    : await query<{ account_user_id: string }>(
        sql`/* readCopyrightRepeatInfringerReviewAccounts */`.append(page),
      )
  return rows.map(row => row.account_user_id)
}

/** Own live review candidates in account deletion order, before taking the case lock. */
export async function lockCopyrightRepeatInfringerReviewAccounts(
  noticeId: string,
  query: TransactionQuery,
): Promise<void> {
  const ids = await readCopyrightRepeatInfringerReviewAccounts(noticeId, query, true)
  lockedReviewAccounts.set(query, { noticeId, ids: new Set(ids) })
}

/** A target added while waiting for the case can require retrying with another account lock. */
export async function recheckCopyrightRepeatInfringerReviewAccounts(
  noticeId: string,
  query: TransactionQuery,
): Promise<string[]> {
  const locked = lockedReviewAccounts.get(query)
  if (locked?.noticeId !== noticeId)
    throw new Error('Repeat-infringer review admission requires locked user rows')
  const current = await readCopyrightRepeatInfringerReviewAccounts(noticeId, query, false)
  if (current.some(id => !locked.ids.has(id)))
    throw new Error('Repeat-infringer review accounts changed while taking locks')
  return current
}
