'use client'

import { clientApi } from './instance'
import type { FinancialProfileResponseBody } from '@/types/api-responses'
import type { CurrencyCode, Money, MoneyRange } from '@ts-shared/money'

export interface FinancialProfileUpdateBody {
  currency?: CurrencyCode
  credit_score_range?: string | null
  stated_income_range?: MoneyRange | null
  total_credit_limit?: Money | null
  years_of_credit_history?: number | null
  hard_inquiries_12m?: number | null
  cards_opened_24m?: number | null
}

export function getMyFinancialProfileClient(
  subjectIndividualId?: string,
): Promise<FinancialProfileResponseBody> {
  return clientApi.get<FinancialProfileResponseBody>('/api/v1/my/financial-profile', {
    searchParams: subjectIndividualId ? { subject_individual_id: subjectIndividualId } : undefined,
  })
}

export function updateMyFinancialProfile(
  body: FinancialProfileUpdateBody,
  experiencePostId?: string,
): Promise<FinancialProfileResponseBody> {
  const path = '/api/v1/my/financial-profile'
  const url =
    experiencePostId === undefined
      ? path
      : `${path}?experience_post_id=${encodeURIComponent(experiencePostId)}`
  return clientApi.put<FinancialProfileResponseBody>(url, body)
}

export function saveApprovedExperienceToProfile(postId: string): Promise<Record<string, never>> {
  return clientApi.put(`/api/v1/my/experience-profile-records/${encodeURIComponent(postId)}`, {})
}
