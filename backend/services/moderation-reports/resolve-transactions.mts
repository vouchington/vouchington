import { beginTransaction } from '@data-stores/psql'
import type { TransactionQuery } from '@data-stores/psql/types'
import sql from 'sql-template-strings'

export async function runInOwnedTransaction<T>(
  run: (query: TransactionQuery) => Promise<T>,
): Promise<T> {
  await using transaction = await beginTransaction()
  const result = await run(transaction)
  await transaction.commit()
  return result
}
export async function lockModerationCases(
  caseIds: string[],
  query: TransactionQuery,
): Promise<void> {
  const ids = [...new Set(caseIds)]
  if (ids.length === 0) return
  // lock-reason: prevents: two reviewers each seeing the other report open and leaving the case unresolved; writer: single and bulk report resolution.
  await query(
    sql`/* lockModerationCases */ SELECT id FROM moderation_cases WHERE id = ANY(${ids}::uuid[]) ORDER BY id FOR UPDATE`,
  )
}
