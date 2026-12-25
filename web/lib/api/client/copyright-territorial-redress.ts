'use client'

import { clientApi } from './instance'
import type {
  CopyrightStaffEuDisputeSettlement,
  CopyrightTerritorialClaimant,
  CopyrightTerritorialComplaint,
  CopyrightTerritorialPoster,
} from '@/types/copyright-territorial'
import type { CopyrightTerritorialJurisdiction } from './copyright-territorial-decisions'

type CopyrightTerritorialStaffPageInfo = {
  has_next_page: boolean
  start_cursor: string | null
  end_cursor: string | null
}
export type CopyrightTerritorialComplaintsPage = {
  copyright_territorial_complaints: CopyrightTerritorialComplaint[]
  page_info: CopyrightTerritorialStaffPageInfo
}
export type CopyrightTerritorialPostersPage = {
  copyright_territorial_posters: CopyrightTerritorialPoster[]
  page_info: CopyrightTerritorialStaffPageInfo
}
export type CopyrightTerritorialClaimantsPage = {
  copyright_territorial_claimants: CopyrightTerritorialClaimant[]
  page_info: CopyrightTerritorialStaffPageInfo
}
export type CopyrightEuDisputeSettlementsPage = {
  copyright_eu_dispute_settlements: CopyrightStaffEuDisputeSettlement[]
  page_info: CopyrightTerritorialStaffPageInfo
  /** False while the operator has EU redress switched off: no new referral can be recorded. */
  can_record_referral: boolean
}
export type CopyrightEuDisputeSettlementResult =
  | 'decided_for_recipient'
  | 'decided_for_platform'
  | 'withdrawn'
  | 'no_decision'

function noticePath(jurisdiction: CopyrightTerritorialJurisdiction, noticeId: string): string {
  const route = jurisdiction === 'eu_dsa' ? 'copyright-eu-notices' : 'copyright-uk-notices'
  return `/api/v1/${route}/${noticeId}`
}

export function listCopyrightTerritorialComplaints(
  noticeId: string,
  options: { after?: string } = {},
): Promise<CopyrightTerritorialComplaintsPage> {
  return clientApi.get(`/api/v1/copyright-notices/${noticeId}/territorial-complaints`, {
    searchParams: { after: options.after },
  })
}

export function listCopyrightTerritorialPosters(
  noticeId: string,
  options: { after?: string; limit?: number } = {},
): Promise<CopyrightTerritorialPostersPage> {
  return clientApi.get(`/api/v1/copyright-notices/${noticeId}/territorial-posters`, {
    searchParams: { after: options.after, limit: options.limit },
  })
}

export function listCopyrightTerritorialClaimants(
  noticeId: string,
  options: { after?: string } = {},
): Promise<CopyrightTerritorialClaimantsPage> {
  return clientApi.get(`/api/v1/copyright-notices/${noticeId}/territorial-claimants`, {
    searchParams: { after: options.after },
  })
}

export function listCopyrightEuStaffDisputeSettlements(
  noticeId: string,
  options: { after?: string } = {},
): Promise<CopyrightEuDisputeSettlementsPage> {
  return clientApi.get(`/api/v1/copyright-notices/${noticeId}/eu-dispute-settlements/staff`, {
    searchParams: { after: options.after },
  })
}

export function decideCopyrightTerritorialRedress(
  jurisdiction: CopyrightTerritorialJurisdiction,
  noticeId: string,
  redressId: string,
  input: { staff_disposition: 'maintain' | 'revoke'; rationale: string },
): Promise<unknown> {
  return clientApi.post(
    `${noticePath(jurisdiction, noticeId)}/redress-requests/${redressId}/decisions`,
    input,
  )
}

export function referCopyrightEuDisputeSettlement(
  noticeId: string,
  input: {
    body_name: string
    referred_at: string
    referred_by_party: 'poster' | 'notifier'
    referred_by_id?: string
  },
): Promise<unknown> {
  return clientApi.post(`${noticePath('eu_dsa', noticeId)}/dispute-settlements`, input)
}

export function recordCopyrightEuDisputeSettlementOutcome(
  noticeId: string,
  referralId: string,
  input: { result: CopyrightEuDisputeSettlementResult; decided_at: string },
): Promise<unknown> {
  return clientApi.post(
    `${noticePath('eu_dsa', noticeId)}/dispute-settlements/${referralId}/outcomes`,
    input,
  )
}

export function recordCopyrightEuDisputeSettlementImplementation(
  noticeId: string,
  referralId: string,
  input: { implemented_at: string },
): Promise<unknown> {
  return clientApi.post(
    `${noticePath('eu_dsa', noticeId)}/dispute-settlements/${referralId}/implementations`,
    input,
  )
}
