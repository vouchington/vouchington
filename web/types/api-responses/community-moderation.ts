import type { ModerationJudgementAction } from '@ts-shared/utils/moderation-policy'
import type {
  ModerationReportStatus,
  ModeratorActionType,
} from '@ts-shared/utils/moderation-catalogs'
import type { PageInfo } from '@voucha/types/pagination'
import type {
  ModerationReportTargetContent,
  ReportReason,
} from '@/lib/api/client/reports-contracts'
import type { PublicUser } from '../user'
import type { CommunityBanEvasionContext } from './community-ban-evasion-context'
import type { ModerationQueueClaim } from './moderation-queue-claim'

export type { CommunityBanEvasionContext, ModerationQueueClaim }

export interface CommunityModeratorStatEntry {
  actor_user_id: string
  total: number
  counts: Partial<Record<ModeratorActionType, number>>
}

export interface CommunityModeratorStatsResponseBody {
  window: 30 | 90
  stats: CommunityModeratorStatEntry[]
  users: Record<string, PublicUser>
}

export interface CommunityModerationReport {
  id: string
  created_at: string
  reviewed_at: string | null
  entity_type: 'post' | 'comment' | 'user'
  entity_id: string
  admin_action_path: string | null
  target_label: string
  target_content: ModerationReportTargetContent | null
  target_path: string | null
  target_pending_community_review?: boolean
  target_automod_held?: boolean
  /** The `review_version` of the waiting post, sent back to reject it. */
  target_review_version?: string | null
  target_user_id?: string | null
  reason: ReportReason
  /** Present only for site-staff community report viewers; omitted in redacted responses. */
  note?: string | null
  status: ModerationReportStatus
  report_count: number
  resolved_by_id: string | null
  judgement?: {
    id: string
    recommended_action: ModerationJudgementAction
    public_response: string
    internal_response: string
    is_stale: boolean
    judged_report_count: number | null
    judged_report_count_capped: boolean
    current_report_count: number
    current_report_count_capped: boolean
  } | null
  reporter_user_id?: string | null
  /** Ban-evasion context for user-entity system reports. */
  community_ban_evasion?: CommunityBanEvasionContext | null
  claim?: ModerationQueueClaim | null
  escalated_at?: string | null
}

export interface CommunityModerationReportsResponseBody {
  reports: CommunityModerationReport[]
  page_info?: PageInfo
}

export interface CommunityMemberVacation {
  community_id: string
  user_id: string
  starts_at: string
  ends_at: string | null
  created_at: string
  updated_at: string
}

export interface ModeratorVacationResponseBody {
  vacation: CommunityMemberVacation | null
  should_suppress_community_digests_while_on_vacation: boolean
}

export interface ModeratorVacationDigestPreferenceResponseBody {
  should_suppress_community_digests_while_on_vacation: boolean
}
