export const spendingFrequencyTypes = {
  monthly: { slug: 'monthly', label: 'Monthly' },
  annually: { slug: 'annually', label: 'Annually' },
} as const

export interface HouseholdRow {
  id: string
  owner_user_id: string
  created_at?: string
  updated_at: string
}

export interface HouseholdMembershipRow {
  id: string
  household_id: string
  relationship: string | null
  updated_at: string
  /**
   * Whether this member lets the household owner see and change their financial profile, by
   * consent in any household they share with that owner. Null when
   * the viewer is neither the owner nor this member, or when there is nothing to allow: the member
   * is the owner or has no account of their own.
   */
  financial_access_granted: boolean | null
  individual: {
    id: string
    user_id: string | null
    username: string | null
    updated_at: string
  }
}

export type HouseholdAccess = 'all' | 'owned' | 'member'

export type HouseholdListOptions = {
  access: HouseholdAccess
  after?: string
  limit: number
}

export type HouseholdMembershipListOptions = {
  after?: string
  limit: number
}
