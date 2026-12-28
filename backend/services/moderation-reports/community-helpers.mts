import { isModerationStaff } from '@services/users'
import type { CommunityBanEvasionContext, ModerationReportSort } from '@services/moderation-reports'

export function redactCommunityReport<
  T extends {
    reporter_user_id?: unknown
    reporter_username?: unknown
    reporter_display_name?: unknown
    reporter_is_deleted?: unknown
    note?: unknown
    proof_deadline_at?: unknown
  },
>(report: T) {
  const {
    reporter_user_id: _,
    reporter_username: _username,
    reporter_display_name: _displayName,
    reporter_is_deleted: _isDeleted,
    note: __,
    proof_deadline_at: _proofDeadline,
    ...redactedReport
  } = report
  return redactedReport
}

/**
 * The viewer's id when they are not site staff, else null. The moderator-content rule then
 * drops reports about posts this viewer wrote while being a current owner or moderator of the
 * post's community: site staff and the other moderators handle those.
 */
export function communityModeratorRestrictedActorId(
  viewer: NonNullable<Parameters<typeof isModerationStaff>[0]> & { id: string },
): string | null {
  return isModerationStaff(viewer) ? null : viewer.id
}

export function redactCommunityBanEvasionContext(context: CommunityBanEvasionContext) {
  return {
    community_id: context.community_id,
    community_slug: context.community_slug,
  }
}

export function communityModeratorVisibleReportSort(
  sort: ModerationReportSort,
): ModerationReportSort {
  return sort === 'severity' ? 'created_at_desc' : sort
}

export function parseCommunityReportSort(value: unknown): ModerationReportSort {
  if (
    value === 'severity' ||
    value === 'most_reported' ||
    value === 'created_at_asc' ||
    value === 'created_at_desc'
  ) {
    return value
  }
  return 'severity'
}
