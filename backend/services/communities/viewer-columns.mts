import sql, { type SQLStatement } from 'sql-template-strings'
export type ViewerFlags = {
  includePendingApplication?: boolean
  includeActiveBan?: boolean
  /** Also report a ban from a public community. It only changes what the viewer is offered. */
  includePublicCommunityBan?: boolean
}

function viewerColumns(viewerId: string | null, flags: ViewerFlags) {
  // Same predicate as getPendingApplicationForUser in applications/pending.mts.
  const pending: SQLStatement =
    flags.includePendingApplication && viewerId
      ? sql`, EXISTS (
        SELECT 1 FROM community_applications ca
        WHERE ca.community_id = c.id AND ca.user_id = ${viewerId}
          AND ca.approved_at IS NULL AND ca.rejected_at IS NULL
      ) AS has_pending_application`
      : sql`, NULL::boolean AS has_pending_application`
  const ban = flags.includeActiveBan
    ? sql`, EXISTS (
      SELECT 1 FROM community_bans cb
      WHERE cb.community_id = c.id AND cb.user_id = ${viewerId}::uuid
        AND cb.lifted_at IS NULL
        AND COALESCE(cb.expires_at, 'infinity'::timestamptz) > CURRENT_TIMESTAMP
    ) AS has_active_ban`
    : sql``
  return sql`,
    cm.id AS membership_id, cm.community_id AS membership_community_id,
    cm.user_id AS membership_user_id, cm.role AS membership_role,
    cm.approved_by_id AS membership_approved_by_id, cm.created_at AS membership_created_at,
    cm.updated_at AS membership_updated_at, cm.removed_at AS membership_removed_at,
    cm.removed_by_id AS membership_removed_by_id`
    .append(pending)
    .append(ban)
}

export function viewerExtra(viewerId: string | null, flags: ViewerFlags = {}) {
  return {
    columns: viewerColumns(viewerId, flags),
    join: sql` LEFT JOIN community_members cm
    ON cm.community_id = c.id AND cm.user_id = ${viewerId}::uuid AND cm.removed_at IS NULL`,
  }
}
