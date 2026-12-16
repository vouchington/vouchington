import type * as Api from './shared'
export * from './memberships'
export * from './membership-mutations'

type LandingPage = Api.LandingPage
type LandingPageCandidates = Api.LandingPageCandidates
type LandingPageWithItems = Api.LandingPageWithItems
type PublicLandingPage = Api.PublicLandingPage

export interface CacheGroup {
  name: string
  prefixes: string[]
}

export interface CacheGroupsResponseBody {
  groups: CacheGroup[]
}

export interface ClearCacheResponseBody {
  success: boolean
  group: string
}

export interface MigrationStatusResponse {
  applied: string[]
  pending: string[]
  total: number
}

export interface RebuildBloomFilterResponse {
  success: boolean
  filter: string
}

export interface PsqlJobEnqueueResponse {
  success: boolean
}

export interface PartitionInfo {
  name: string
  bound: string
  size_bytes: number
  drop_refusal:
    | 'no-declared-retention'
    | 'inside-retention'
    | 'legal-hold'
    | 'in-flight'
    | 'check-pending'
    | null
}

interface PartitionTable {
  name: string
  estimated_rows: number
  minimum_split_rows: number
  high_water_rows: number
  first_split_pending?: boolean
  split_refusal?: 'validate_timeout'
  split_operator: 'classifier' | 'user-data-request' | null
  partition_count: number
  total_size_bytes: number
  partitions: PartitionInfo[]
}

export interface PartitionStatusResponseBody {
  tables: PartitionTable[]
}

export interface LandingPageResponseBody {
  landing_page: LandingPage | LandingPageWithItems
}

/**
 * GET /api/v1/my/landing-pages — bounded by the configured cap and schema slots, so no
 * page_info (unlike the cursor-paginated admin listing).
 */
export interface MyLandingPageListResponseBody {
  results: LandingPage[]
}

export interface LandingPageDetailResponseBody {
  landing_page: LandingPageWithItems
  item_limit: number
}

export interface LandingPageCandidatesResponseBody {
  candidates: LandingPageCandidates
  page_info: Api.PageInfo
  item_limit: number
}

export type PublicLandingPageResponseBody = PublicLandingPage

export type { RefundableCharge, RefundableChargesResponseBody } from './memberships-refund.ts'
export type { MembershipRefundResponseBody } from './memberships-refund.ts'
