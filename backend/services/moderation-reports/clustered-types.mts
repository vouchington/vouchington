import type {
  ModerationReportEntityType,
  ModerationReportReason,
  ModerationReportStatus,
} from './config.mts'
import type { PendingModerationReport } from './pending-moderation-report.mts'
import type { ModerationReportTargetContent } from './target-metadata.mts'
import type { ModerationReportSort } from './sort-sql.mts'
import type { PrivateUser } from '@services/users/types'

export type ModerationReportReasonBreakdown = Array<{
  reason: ModerationReportReason
  count: number
}>

export type ModerationReportClusterIndicators = {
  content_hash_duplicate: boolean
  embeddings_similarity: boolean
}

export type ClusteredPendingModerationReport = PendingModerationReport & {
  report_count_capped: boolean
}

export type ModerationReportEntityCluster = {
  id: string
  entity_type: ModerationReportEntityType
  entity_id: string
  report_count: number
  report_count_capped: boolean
  summary_capped: boolean
  reporter_count: number
  reason_breakdown: ModerationReportReasonBreakdown
  first_reported_at: Date
  last_reported_at: Date
  target_label: string
  target_content: ModerationReportTargetContent | null
  target_path: string | null
  admin_action_path: string | null
  target_user_id: string | null
  target_available: boolean | null
  removed_from_community?: boolean
  target_is_restricted: boolean
  /** An owner or moderator of the community wrote the target. False if the viewer may not see its author. */
  about_community_moderator: boolean
  indicators: ModerationReportClusterIndicators
  reports: ClusteredPendingModerationReport[]
}

export type ModerationReportDuplicateCluster = {
  id: string
  signal: 'content_hash_duplicate' | 'embeddings_similarity'
  post_count: number
  report_count: number
  report_count_capped: boolean
  summary_capped: boolean
  reason_breakdown: ModerationReportReasonBreakdown
  first_reported_at: Date
  last_reported_at: Date
  clusters: ModerationReportEntityCluster[]
}

export type ClusteredModerationReportsResponse = {
  cluster_mode: 'entity'
  results: ModerationReportEntityCluster[]
  duplicate_clusters: ModerationReportDuplicateCluster[]
  page_info: {
    has_next_page: boolean
    has_previous_page: boolean
    start_cursor: string | null
    end_cursor: string | null
  }
}

export type ListClusteredModerationReportsOptions = {
  limit: number
  cursorScope: string
  status?: ModerationReportStatus
  sort?: ModerationReportSort
  beforeCursor?: {
    createdAt: string
    entityType: string
    id: string
    sort?: ModerationReportSort
  } | null
  cursorDirection?: 'after' | 'before'
  /** Only clusters whose target is a community moderator's own content. */
  aboutCommunityModerator?: boolean
  /** Decides who sees an anonymous post's author; hidden when omitted. */
  viewer?: PrivateUser | null
}

export type ClusterRow = {
  entity_type: ModerationReportEntityType
  entity_id: string
  report_count: number
  report_count_capped: boolean
  reporter_count: number
  reason_counts: Record<string, number> | null
  first_reported_at: Date
  last_reported_at: Date
  cursor_created_at: string
  admin_action_path: string | null
  target_label: string
  target_content: ModerationReportTargetContent | null
  target_path: string | null
  target_user_id: string | null
  target_available: boolean | null
  removed_from_community?: boolean
  target_is_restricted: boolean
  target_is_anonymous?: boolean
  about_community_moderator: boolean
}

export type SelectClusterRowsOptions = Pick<
  ListClusteredModerationReportsOptions,
  'limit' | 'beforeCursor' | 'cursorDirection' | 'viewer'
> & { sortAsc: boolean; status: ModerationReportStatus; aboutCommunityModerator?: boolean }

export type PostIndicatorsById = Map<
  string,
  {
    indicators: ModerationReportClusterIndicators
    contentHashHex: string | null
  }
>
