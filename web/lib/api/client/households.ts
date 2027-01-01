'use client'

import { clientApi } from './instance'
import { assertEncodablePathSegmentIdentifier } from '@vouchington/api-client'
import type { HouseholdResponseBody, ListResponse } from '@/types/api-responses'
import type { HouseholdListPage } from '@/lib/household-list'
import type { HouseholdListOptions, HouseholdMembership } from '@/types/my'

export function createHousehold(
  body: unknown,
  idempotencyKey: string,
): Promise<HouseholdResponseBody> {
  return clientApi.post<HouseholdResponseBody>('/api/v1/households', body, {
    headers: { 'Idempotency-Key': idempotencyKey },
  })
}

export function getHouseholdsClient(
  options: HouseholdListOptions = {},
): Promise<HouseholdListPage> {
  return clientApi.get<HouseholdListPage>('/api/v1/households', {
    searchParams: { ...options },
  })
}

export function getHouseholdMembershipsClient(
  householdId: string,
  options: { after?: string; limit?: number } = {},
): Promise<ListResponse<HouseholdMembership>> {
  const safeHouseholdId = assertEncodablePathSegmentIdentifier(householdId)
  return clientApi.get<ListResponse<HouseholdMembership>>(
    `/api/v1/households/${encodeURIComponent(safeHouseholdId)}/memberships`,
    { searchParams: options },
  )
}

export function removeHouseholdMembership(
  householdId: string,
  membershipId: string,
): Promise<void> {
  const safeHouseholdId = assertEncodablePathSegmentIdentifier(householdId)
  const safeMembershipId = assertEncodablePathSegmentIdentifier(membershipId)
  return clientApi.delete(
    `/api/v1/households/${encodeURIComponent(safeHouseholdId)}/memberships/${encodeURIComponent(safeMembershipId)}`,
  )
}

/** The current user's own consent; the API has no way to set another member's. */
export function setHouseholdFinancialAccess(householdId: string, granted: boolean): Promise<void> {
  const safeHouseholdId = assertEncodablePathSegmentIdentifier(householdId)
  const path = `/api/v1/households/${encodeURIComponent(safeHouseholdId)}/financial-access`
  return granted ? clientApi.put(path, {}) : clientApi.delete(path)
}
