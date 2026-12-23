import type { MembershipFixture } from './native-household-pagination-cases.mts'

/** Members without an account of their own, so there is no financial access to grant. */
export function accountlessMemberships(householdId: string): MembershipFixture[] {
  return [
    {
      id: '00000000-0000-7000-8000-000000000202',
      financial_access_granted: null,
      household_id: householdId,
      relationship: ' ',
      updated_at: '2026-07-01T00:00:00Z',
      individual: {
        id: '00000000-0000-7000-8000-000000000302',
        user_id: null,
        username: null,
        updated_at: '2026-07-01T00:00:00Z',
      },
    },
    {
      id: '00000000-0000-7000-8000-000000000203',
      financial_access_granted: null,
      household_id: householdId,
      relationship: null,
      updated_at: '2026-06-30T00:00:00Z',
      individual: {
        id: '00000000-0000-7000-8000-000000000303',
        user_id: null,
        username: null,
        updated_at: '2026-06-30T00:00:00Z',
      },
    },
  ]
}
