import { isPreciseTimestampString } from '@modules/pagination'
import { isUUID } from '@modules/utils/ids'
import { assertSafeSqlAlias } from '@modules/utils/sql-alias'
import sql, { type SQLStatement } from 'sql-template-strings'
import { grantedFinancialMembershipSql } from '../financial-access.mts'
import type { HouseholdMembershipRow } from '../types.mts'

/** Precise membership timestamp shared by the list query and membership create. */
export function membershipUpdatedAtSql(alias: string): string {
  return `to_char(${sqlIdentifier(alias)}.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
}

/** Individual object shared by the list query and membership create. */
export function membershipIndividualSql(individualAlias: string, userAlias: string): string {
  const individual = sqlIdentifier(individualAlias)
  const user = sqlIdentifier(userAlias)
  return `json_build_object('id', ${individual}.id, 'user_id', ${user}.id, 'username', ${user}.username, 'updated_at', ${individual}.updated_at)`
}

/**
 * `financial_access_granted` for a membership row aliased `hm` whose user is joined as `u`. Consent is
 * to the owner, so it is the same in every household the member shares with that owner.
 */
export function membershipFinancialAccessSql(viewerUserId: string): SQLStatement {
  return sql`(
    SELECT CASE
      WHEN u.id IS NULL OR u.deleted_at IS NOT NULL OR u.id = access_household.owner_user_id THEN NULL
      WHEN ${viewerUserId} IN (u.id, access_household.owner_user_id)
        THEN EXISTS (`.append(
    grantedFinancialMembershipSql({
      ownerUserId: sql`access_household.owner_user_id`,
      subjectIndividualId: sql`hm.individual_id`,
    }),
  ).append(sql`)
    END
    FROM households access_household
    WHERE access_household.id = hm.household_id
  ) AS financial_access_granted`)
}

function sqlIdentifier(alias: string): string {
  assertSafeSqlAlias(alias, `Invalid SQL identifier: ${alias}`)
  return alias
}

export type HouseholdMembershipPageSqlRow = {
  id: string | null
  household_id: string | null
  relationship: string | null
  updated_at: string | null
  cursor_updated_at: string | null
  financial_access_granted: unknown
  individual: unknown
  household_exists: unknown
  can_view: unknown
}

type AuthorizedHouseholdMembershipCursorRow = HouseholdMembershipRow & {
  cursor_updated_at: string
  household_exists: true
  can_view: true
}

export function isAuthorizedHouseholdMembershipCursorRow(
  row: HouseholdMembershipPageSqlRow,
): row is AuthorizedHouseholdMembershipCursorRow {
  if (
    row.household_exists !== true ||
    row.can_view !== true ||
    typeof row.id !== 'string' ||
    !isUUID(row.id) ||
    typeof row.household_id !== 'string' ||
    !isUUID(row.household_id) ||
    (row.relationship !== null && typeof row.relationship !== 'string') ||
    typeof row.updated_at !== 'string' ||
    (row.financial_access_granted !== null && typeof row.financial_access_granted !== 'boolean') ||
    typeof row.cursor_updated_at !== 'string' ||
    !isPreciseTimestampString(row.cursor_updated_at) ||
    typeof row.individual !== 'object' ||
    row.individual === null
  ) {
    return false
  }
  const individual = row.individual as Record<string, unknown>
  return (
    typeof individual.id === 'string' &&
    isUUID(individual.id) &&
    (individual.user_id === null || typeof individual.user_id === 'string') &&
    (individual.username === null || typeof individual.username === 'string') &&
    typeof individual.updated_at === 'string'
  )
}
