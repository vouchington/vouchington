import { assertSafeSqlIdentifier } from '@vouchington/postgres/partitions'

export const ACCOUNT_HOLD_KEYS = `SELECT hold.account_user_id AS key
    FROM user_legal_preservation_holds hold
    WHERE hold.released_at IS NULL`

/** Seek the first indexed account at or after each hold, then compare it outside LIMIT. */
export function legalHoldAccountProbe(partition: string, column: string): string {
  const accountColumn = assertSafeSqlIdentifier(column)
  return `SELECT 1 FROM (${ACCOUNT_HOLD_KEYS}) AS hold
    JOIN LATERAL (
      SELECT candidate_row.${accountColumn} AS held_account_user_id
      FROM ${partition} AS candidate_row
      WHERE candidate_row.${accountColumn} >= hold.key
      ORDER BY candidate_row.${accountColumn}, candidate_row.id
      LIMIT 1
    ) AS held_row ON held_row.held_account_user_id = hold.key
    LIMIT 1`
}
