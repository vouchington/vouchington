import 'server-only'
import { cache } from 'react'
import type { ContributionStatusResponseBody } from '@/types/api-responses/urls-onboarding-and-trends'

// The page and its sidebar share a contribution status but may render on opposite
// sides of a rounding boundary. Use one clock reading per Server Component request.
export const getContributionTimeMs = cache(() => Date.now())

export function isContributionGated(
  status: ContributionStatusResponseBody | null | undefined,
): status is ContributionStatusResponseBody {
  if (!status) return false

  return !status.contribution_status.allowed || !status.admission.allowed
}
