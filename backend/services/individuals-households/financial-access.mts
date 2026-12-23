import { write } from '@data-stores/psql'
import { validateUUID } from '@modules/utils/ids'
import type { PrivateUser } from '@services/users/types'
import assert from 'http-assert'
import sql, { type SQLStatement } from 'sql-template-strings'

/**
 * The one condition under which a user may read or change another person's financial data: the
 * user owns a household in which that person, who has their own account, allowed it. It selects
 * the granting memberships and belongs inside the statement that reads or writes, so that a
 * withdrawal cannot slip between the check and the use.
 */
export function grantedFinancialMembershipSql({
  ownerUserId,
  subjectIndividualId,
  membershipId,
}: {
  ownerUserId: string
  /** A bound value (sql`${id}`) or a column of the surrounding statement. */
  subjectIndividualId: SQLStatement
  /** Restricts the grant to one membership, as a column of the surrounding statement. */
  membershipId?: SQLStatement
}): SQLStatement {
  const statement = sql`
    SELECT granting_member.id
    FROM household_members granting_member
    JOIN households granting_household ON granting_household.id = granting_member.household_id
    JOIN users granting_subject
      ON granting_subject.individual_id = granting_member.individual_id
      AND granting_subject.deleted_at IS NULL
    WHERE granting_household.owner_user_id = ${ownerUserId}
      AND granting_member.financial_access_granted_at IS NOT NULL
      AND granting_member.individual_id = `.append(subjectIndividualId)
  if (membershipId) statement.append(sql` AND granting_member.id = `).append(membershipId)
  return statement
}

/** Grants or withdraws the caller's own consent. There is no way to name another member. */
export async function setHouseholdFinancialAccess(
  currentUser: PrivateUser,
  householdId: string,
  granted: boolean,
): Promise<void> {
  validateUUID(householdId)
  const { rowCount } = await write(sql`/* setHouseholdFinancialAccess */
    UPDATE household_members member
    SET financial_access_granted_at = CASE
      WHEN ${granted} THEN COALESCE(member.financial_access_granted_at, CURRENT_TIMESTAMP)
    END
    FROM households household
    WHERE household.id = member.household_id
      AND member.household_id = ${householdId}
      AND member.individual_id = ${currentUser.individual_id}::uuid
      AND household.owner_user_id <> ${currentUser.id}
  `)
  assert(rowCount, 404, 'Membership not found')
}
