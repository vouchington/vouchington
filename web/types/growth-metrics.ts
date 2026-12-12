export type GrowthRange = 'today' | '7d' | '30d' | '90d' | 'all'

interface DailyExperience {
  date: string // ISO date string YYYY-MM-DD
  count: number
}

export interface UserGrowth {
  total_users: number
  new_users: number
  dau: number
  mau: number
  dau_mau_ratio: number
  signups_over_time: DailyExperience[]
}

interface ContentByType {
  review: number
  experience: number
  discussion: number
  comment: number
  story: number
}

export interface ContentProduction {
  total_posts: number
  posts_by_type: ContentByType
  contributions_per_active_user: number
  clearance_approval_rate: number
  content_over_time: DailyExperience[]
}

export interface Engagement {
  votes_cast: number
  comments_created: number
  follows_created: number
  avg_follows_per_user: number
  votes_over_time: DailyExperience[]
  comments_over_time: DailyExperience[]
  follows_over_time: DailyExperience[]
}

export interface NetworkEffects {
  referral_coefficient: number
  topic_coverage_rate: number
  // Deprecated: always 0; the dashboard does not show it.
  landing_page_visits: number
  new_signups: number
  // Deprecated: always 0; the dashboard does not show it.
  signup_visit_ratio: number
}

type MembershipsByTier = Record<string, number>

export interface Revenue {
  active_memberships: number
  memberships_by_tier: MembershipsByTier
  mrr_by_currency: ScaledMoneyAggregate[]
  upgrades: number
  downgrades: number
  cancellations: number
  churn_rate: number
}

export interface InfrastructureMetrics {
  crawler_success_rate: number | null
  queue_throughput: number | null
  cache_hit_rate: number | null
  ai_token_usage: number | null
}

export interface GrowthMetrics {
  range: GrowthRange
  period_start: string
  period_end: string
  user_growth: UserGrowth
  content_production: ContentProduction
  engagement: Engagement
  network_effects: NetworkEffects
  revenue: Revenue
  // Deprecated: always all-null; the dashboard does not show it.
  infrastructure: InfrastructureMetrics
}
import type { ScaledMoneyAggregate } from '@ts-shared/money'
