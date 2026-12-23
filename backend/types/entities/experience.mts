import type { CurrencyCode, Money, MoneyRange } from '@ts-shared/money'

export type ExperienceSeriesMember = {
  id: string
  title: string
  slug: string | null
  declared_language: string | null
  lingua_rs_detected_language: string | null
}

export type ExperienceSeriesPostFields = {
  experience_series_preview?: ExperienceSeriesMember[]
  experience_series_neighbors?: {
    previous: ExperienceSeriesMember[]
    next: ExperienceSeriesMember[]
  }
  can_add_experience_follow_up?: boolean
  experience_series_anonymity_locked?: boolean
  can_follow_experience_series?: boolean
}

export type ExperienceTemplateKey =
  | 'credit_card'
  | 'bank_account'
  | 'airline_loyalty'
  | 'university'
  | 'employer'
  | 'citizenship_visa'
  | 'property_management'

export type PostExperienceFacts = {
  outcome: string | null
  outcome_text: string | null
  occurred_on: string | null
  occurred_precision: 'day' | 'month' | null
}

// Credit score brackets
type CreditScoreRange = '300-579' | '580-669' | '670-739' | '740-799' | '800-850'

export type ReviewLinkedExperience = {
  id: string
  title: string
  lingua_rs_detected_language?: string | null
  series_preview?: ExperienceSeriesMember[]
}

export type UserFinancialProfile = {
  individual_id: string
  credit_score_range: CreditScoreRange | null
  stated_income_range: MoneyRange | null
  // Total credit limit across all open cards
  total_credit_limit: Money | null
  currency: CurrencyCode
  years_of_credit_history: number | null
  // Hard credit inquiries in the last 12 months
  hard_inquiries_12m: number | null
  // New credit cards opened in the last 24 months
  cards_opened_24m: number | null
  updated_at: Date
}
