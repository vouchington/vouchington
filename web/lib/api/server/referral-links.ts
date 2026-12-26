import { cache } from 'react'
import { serverApi } from './instance'
import { returnNullForMissingEntity } from '@vouchington/api-client'
import type {
  PrioritizedReferralLinksResponse,
  ListResponse,
  PageInfo,
  UserReferralLinkSummary,
  UserReferralLinkWithDetails,
} from '@/types/api-responses'

export const getPrioritizedReferralLinks = cache(
  (referralProgramId: string): Promise<PrioritizedReferralLinksResponse> => {
    return serverApi.get<PrioritizedReferralLinksResponse>(
      `/api/v1/topics/${referralProgramId}/prioritized-referral-links`,
    )
  },
)

interface ReferralLinkResult {
  id: string
  url: string
  label: string | null
  referral_program_id: string
  user_id: string
}

export const getMyReferralLinks = cache(
  (referralProgramId: string): Promise<ListResponse<ReferralLinkResult> | null> => {
    return returnNullForMissingEntity(
      serverApi.get<ListResponse<ReferralLinkResult>>('/api/v1/referral-links', {
        searchParams: { referral_program_id: referralProgramId },
      }),
    )
  },
)

export const getAllMyReferralLinks = cache(
  (): Promise<ListResponse<UserReferralLinkWithDetails> | null> => {
    return returnNullForMissingEntity(
      serverApi.get<ListResponse<UserReferralLinkWithDetails>>('/api/v1/referral-links'),
    )
  },
)

export const getUserReferralLinksList = cache(
  (userId: string): Promise<ListResponse<UserReferralLinkSummary> | null> => {
    return returnNullForMissingEntity(
      serverApi.get<ListResponse<UserReferralLinkSummary>>('/api/v1/referral-links', {
        searchParams: { user_id: userId },
      }),
    )
  },
)

export interface OfficialReferralLink {
  id: string
  url: string
  label: string | null
  activated_at: string | null
}

export interface OfficialReferralLinkPage {
  official_referral_links: OfficialReferralLink[]
  page_info: PageInfo
}

export const getOfficialReferralLinks = cache(
  (referralProgramId: string): Promise<OfficialReferralLinkPage> => {
    return serverApi.get<OfficialReferralLinkPage>(
      `/api/v1/referral-programs/${referralProgramId}/official-referral-links`,
    )
  },
)

export const getReferralProgramValidationInfo = cache(
  (
    referralProgramId: string,
  ): Promise<{ user_help_text: string; example_urls: string[] } | null> => {
    return returnNullForMissingEntity(
      serverApi
        .get<{ validation_info: { user_help_text: string; example_urls: string[] } }>(
          `/api/v1/topics/${referralProgramId}/referral-program/validation-info`,
        )
        .then(data => data.validation_info),
    )
  },
)

export interface ReferralLinkValidationSummary {
  id: string
  slug: string
  user_help_text: string
  updated_at: string
}

export interface ReferralProgramValidationPage {
  results: ReferralLinkValidationSummary[]
  page_info: {
    has_next_page: boolean
    end_cursor: string | null
    start_cursor: string | null
  }
}

const PROGRAM_VALIDATION_PAGE_LIMIT = 100

export const getReferralProgramValidations = cache(
  (referralProgramId: string, after?: string): Promise<ReferralProgramValidationPage> => {
    return serverApi.get<ReferralProgramValidationPage>(
      `/api/v1/topics/${referralProgramId}/referral-program/validations`,
      {
        searchParams: after
          ? { limit: PROGRAM_VALIDATION_PAGE_LIMIT, after }
          : { limit: PROGRAM_VALIDATION_PAGE_LIMIT },
      },
    )
  },
)

export const getReferralProgramLinkedValidation = cache(
  (
    referralProgramId: string,
    validationIdOrSlug: string,
  ): Promise<ReferralLinkValidationSummary | null> =>
    returnNullForMissingEntity(
      serverApi
        .get<{ validation: ReferralLinkValidationSummary }>(
          `/api/v1/topics/${referralProgramId}/referral-program/validations/${validationIdOrSlug}`,
        )
        .then(data => data.validation),
    ),
)
