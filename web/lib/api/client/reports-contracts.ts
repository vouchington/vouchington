import type {
  ModerationReportEntityType,
  ModerationReportReason,
} from '@ts-shared/utils/moderation-reports'
import type { CommunityBanEvasionContext } from '@/types/api-responses/community-ban-evasion-context'

export type ReportReason = ModerationReportReason
export type ReportableEntityType = ModerationReportEntityType
export type ModerationReportStatus = 'pending' | 'reviewed' | 'actioned' | 'dismissed'
export type ModerationReportTargetContent = {
  kind: 'post' | 'comment'
  text: string
  preview?: {
    text: string
    truncated: boolean
    declared_language: string | null
    lingua_rs_detected_language: string | null
  }
  declared_language: string | null
  lingua_rs_detected_language: string | null
}

interface ModerationReportListItem {
  id: string
  case_id: string
  created_at: string
  reviewed_at: string | null
  entity_type: ReportableEntityType
  entity_id: string
  target_label: string
  target_content: ModerationReportTargetContent | null
  target_path: string | null
  target_available: boolean | null
  reason: ReportReason
  status: ModerationReportStatus
  report_count: number
}

export interface MemberModerationReport extends ModerationReportListItem {
  post_moderation_context: unknown
}

export interface StaffModerationReport extends ModerationReportListItem {
  admin_action_path: string | null
  target_user_id: string | null
  removed_from_community?: boolean
  target_is_restricted: boolean
  reporter_user_id: string
  reporter_username: string | null
  reporter_display_name: string | null
  reporter_is_deleted: boolean | null
  note: string | null
  reported_note?: string | null
  url_vouch_note_id?: string | null
  can_remove_vouch_note?: boolean
  resolved_by_id: string | null
  resolver_username: string | null
  resolver_display_name: string | null
  resolver_is_deleted: boolean | null
  is_system_generated: boolean
  automatic_judgement_enabled: boolean
  community_ban_evasion?: CommunityBanEvasionContext | null
  judgement: {
    id: string
    recommended_action: 'no_action' | 'warn' | 'remove' | 'escalate'
    public_response: string
    internal_response: string
    is_stale: boolean
    judged_report_count: number | null
    judged_report_count_capped: boolean
    current_report_count: number
    current_report_count_capped: boolean
  } | null
  post_moderation_context: unknown
}

interface ModerationReportsPageInfo {
  page_info: {
    has_next_page: boolean
    has_previous_page: boolean
    start_cursor: string | null
    end_cursor: string | null
  }
}

export interface MemberFlatModerationReportsResponse extends ModerationReportsPageInfo {
  results: MemberModerationReport[]
}

export interface StaffFlatModerationReportsResponse extends ModerationReportsPageInfo {
  results: StaffModerationReport[]
}

interface ModerationReportClusterIndicators {
  content_hash_duplicate: boolean
  embeddings_similarity: boolean
}

export interface StaffModerationReportCluster {
  id: string
  entity_type: ReportableEntityType
  entity_id: string
  report_count: number
  report_count_capped: boolean
  summary_capped: boolean
  reporter_count: number
  reason_breakdown: Array<{ reason: ReportReason; count: number }>
  first_reported_at: string
  last_reported_at: string
  target_label: string
  target_content: ModerationReportTargetContent | null
  target_path: string | null
  admin_action_path: string | null
  target_user_id: string | null
  target_available: boolean | null
  removed_from_community?: boolean
  target_is_restricted: boolean
  /** The reported post or comment was written by the owner of its community. */
  about_community_moderator: boolean
  indicators: ModerationReportClusterIndicators
  reports: StaffClusteredModerationReport[]
}

export type StaffClusteredModerationReport = StaffModerationReport & {
  report_count_capped: boolean
}

export interface StaffModerationReportDuplicateCluster {
  id: string
  signal: 'content_hash_duplicate' | 'embeddings_similarity'
  post_count: number
  report_count: number
  report_count_capped: boolean
  summary_capped: boolean
  reason_breakdown: Array<{ reason: ReportReason; count: number }>
  first_reported_at: string
  last_reported_at: string
  clusters: StaffModerationReportCluster[]
}

export interface StaffClusteredModerationReportsResponse extends ModerationReportsPageInfo {
  cluster_mode: 'entity'
  results: StaffModerationReportCluster[]
  duplicate_clusters: StaffModerationReportDuplicateCluster[]
}

export interface ModerationReportResolutionResponse {
  report: {
    id: string
    case_id: string
    created_at: string
    reviewed_at: string
    reporter_user_id: string
    entity_type: ReportableEntityType
    entity_id: string
    reason: ReportReason
    note: string | null
    status: 'reviewed' | 'dismissed'
    resolved_by_id: string
  }
}

export interface RerunReportJudgementResponse {
  queued: true
  rerun_by_id: string
  run_id: string
}

export interface ReportJudgementRunResponse {
  run_id: string
  status: 'active' | 'succeeded' | 'failed' | 'expired'
  judgement_id: string | null
}
