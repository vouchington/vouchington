import { write } from '@data-stores/psql'
import { validateUUID } from '@modules/utils/ids'
import type { PrivateUser } from '@services/users/types'
import assert from 'http-assert'
import sql, { type SQLStatement } from 'sql-template-strings'

/**
 * The one condition under which a user may read or change another person's financial data: the
 * user owns a household in which that person, who has their own account, allowed it. A grant in any
 * of the user's households counts, for reading and for writing alike. It selects the granting
 * memberships, so that a withdrawal cannot slip between the check and the use:
 * - a read puts it inside the reading statement;
 * - a write checks it in the writing transaction and locks the row it relied on, with
 *   `FOR SHARE OF granting_member NOWAIT`.
 */
export function grantedFinancialMembershipSql({
  ownerUserId,
  subjectIndividualId,
}: {
  /** A bound value or a column, as below. */
  ownerUserId: SQLStatement
  /** A bound value (sql`${id}`) or a column of the surrounding statement. */
  subjectIndividualId: SQLStatement
}): SQLStatement {
  return sql`
    SELECT granting_member.id
    FROM household_members granting_member
    JOIN households granting_household ON granting_household.id = granting_member.household_id
    JOIN users granting_subject
      ON granting_subject.individual_id = granting_member.individual_id
      AND granting_subject.deleted_at IS NULL
    WHERE granting_household.owner_user_id = `
    .append(ownerUserId)
    .append(sql`
      AND granting_member.financial_access_granted_at IS NOT NULL
      AND granting_member.individual_id = `)
    .append(subjectIndividualId)
}

/**
 * Grants or withdraws the caller's own consent. There is no way to name another member. Consent is
 * to the owner, so withdrawing it in one household clears it in every household of that owner.
 */
export async function setHouseholdFinancialAccess(
  currentUser: PrivateUser,
  householdId: string,
  granted: boolean,
): Promise<void> {
  validateUUID(householdId)
  const { rowCount } = await write(sql`/* setHouseholdFinancialAccess */
    WITH consent AS (
      SELECT household.owner_user_id
      FROM household_members member
      JOIN households household ON household.id = member.household_id
      WHERE member.household_id = ${householdId}
        AND member.individual_id = ${currentUser.individual_id}::uuid
        AND household.owner_user_id <> ${currentUser.id}
    )
    UPDATE household_members member
    SET financial_access_granted_at = CASE
      WHEN ${granted} THEN COALESCE(member.financial_access_granted_at, CURRENT_TIMESTAMP)
    END
    FROM households household
    JOIN consent ON consent.owner_user_id = household.owner_user_id
    WHERE household.id = member.household_id
      AND member.individual_id = ${currentUser.individual_id}::uuid
      AND (NOT ${granted} OR member.household_id = ${householdId})
  `)
  assert(rowCount, 404, 'Membership not found')
}
