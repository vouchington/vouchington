import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import type { PrivateUser } from '@services/users/types'
import type { HouseholdRow } from '../types.mts'
import {
  membershipFinancialAccessSql,
  membershipIndividualSql,
  membershipUpdatedAtSql,
  type HouseholdMembershipPageSqlRow,
} from './household-membership-page-row.mts'
import { membershipPage, getHouseholdMembershipCursorScope } from './household-lists.mts'

/** Recheck membership on the writer, including when the list replica lags a removal. */
export async function sharedMembershipPreviews(
  currentUser: PrivateUser,
  households: HouseholdRow[],
  limit: number,
) {
  if (!households.length) return {}
  const ids = households.map(h => h.id)
  const query = sql`/* sharedMembershipPreviews */
    SELECT hm.id, hm.household_id, hm.relationship, TRUE AS household_exists, TRUE AS can_view, `
  query.append(membershipUpdatedAtSql('hm'))
  query.append(sql` AS updated_at, `)
  query.append(membershipUpdatedAtSql('hm'))
  query.append(sql` AS cursor_updated_at, `)
  query.append(membershipIndividualSql('i', 'u'))
  query.append(sql` AS individual, `)
  query.append(membershipFinancialAccessSql(currentUser.id))
  query.append(sql`
    FROM household_members viewer
    CROSS JOIN LATERAL (
      SELECT m.id, m.household_id, m.relationship, m.updated_at, m.individual_id,
        m.financial_access_granted_at
      FROM household_members m
      WHERE m.household_id = viewer.household_id
      ORDER BY m.updated_at DESC, m.id DESC
      LIMIT ${limit + 1}
    ) hm
    JOIN individuals i ON i.id = hm.individual_id
    LEFT JOIN users u ON u.individual_id = i.id
    WHERE viewer.individual_id = ${currentUser.individual_id}::uuid
      AND viewer.household_id = ANY(${ids}::uuid[])
    ORDER BY hm.household_id, hm.updated_at DESC, hm.id DESC`)
  const { rows } = await write<HouseholdMembershipPageSqlRow>(query)
  const groups = Map.groupBy(rows, row => row.household_id)
  return Object.fromEntries(
    ids.flatMap(id => {
      const group = groups.get(id)
      return group
        ? [[id, membershipPage(group, getHouseholdMembershipCursorScope(id), limit)] as const]
        : []
    }),
  )
}
