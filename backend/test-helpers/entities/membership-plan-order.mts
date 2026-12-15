import { read } from '@data-stores/psql'
import sql from 'sql-template-strings'
import type { MembershipPlanSlug } from '@voucha/types/entities/membership'

export async function getTestMembershipPlansDescending(): Promise<MembershipPlanSlug[]> {
  const { rows } = await read<{
    plan: MembershipPlanSlug
  }>(sql`/* getTestMembershipPlansDescending */
    SELECT plan FROM unnest(enum_range(NULL::membership_plan_slugs)) AS plans(plan)
    ORDER BY plan DESC
  `)
  return rows.map(row => row.plan)
}
