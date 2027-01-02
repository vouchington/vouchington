import type { PendingModerationReport, RedactedModerationReport } from './get.mts'
import type { PostModerationContext } from './post-moderation-context.mts'
import { applyDeletedTargetLabel } from './deleted-target-label.mts'

export function redactModerationReportRows(
  reports: readonly PendingModerationReport[],
  options: {
    reporterUserId?: string
    downgradePostModerationContext: (
      context: PostModerationContext | null,
    ) => PostModerationContext | null
  },
): RedactedModerationReport[] {
  const { reporterUserId, downgradePostModerationContext } = options
  const redacted = reports.flatMap(rawReport => {
    // Defense-in-depth for callers of this redaction layer if the SQL filter changes.
    if (rawReport.is_system_generated) return []
    if (reporterUserId && rawReport.reporter_user_id !== reporterUserId) return []
    const report = applyDeletedTargetLabel(rawReport)
    const {
      reporter_user_id: _r,
      reporter_username: _u,
      reporter_display_name: _ud,
      reporter_is_deleted: _uid,
      note: _n,
      reported_note: _rn,
      url_vouch_note_id: _vn,
      can_remove_vouch_note: _canRemove,
      resolved_by_id: _rid,
      resolver_username: _ru,
      resolver_display_name: _rd,
      resolver_is_deleted: _ruid,
      admin_action_path: _a,
      target_user_id: _tuid,
      post_moderation_context,
      target_is_restricted,
      removed_from_community: _removed,
      target_label,
      target_content,
      target_path,
      judgement: _j,
      community_ban_evasion: _cbe,
      is_system_generated: _sg,
      automatic_judgement_enabled: _aje,
      proof_deadline_at: _p,
      ...rest
    } = report
    // Hidden = private/followers-only or soft-deleted: withhold content-derived data.
    const hidden = target_is_restricted || rest.target_available === false
    return [
      {
        ...rest,
        target_label:
          target_is_restricted && rest.target_available !== false
            ? '[Private content]'
            : target_label,
        target_content: hidden ? null : target_content,
        target_path: hidden ? null : target_path,
        post_moderation_context: hidden
          ? null
          : downgradePostModerationContext(post_moderation_context),
      },
    ]
  })
  return redacted as RedactedModerationReport[]
}
