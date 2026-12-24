import { canViewAnonymousAuthor } from '@services/users/can-view-anonymous-author'
import { isAdminUser } from '@services/users/authorization'
import type { PrivateUser } from '@services/users/types'

type ReportTarget = { target_user_id: string | null; target_is_anonymous?: boolean }

/** A report target's user id. For an anonymous post it follows the viewer's access to the author. */
export function visibleTargetUserId(
  { target_user_id, target_is_anonymous }: ReportTarget,
  viewer?: PrivateUser | null,
): string | null {
  return target_is_anonymous && !canViewAnonymousAuthor({ created_by_id: target_user_id }, viewer)
    ? null
    : target_user_id
}

/** Applies the rule to a row and drops the flag, which is not part of any report response. */
export function maskReportTargetAuthor<T extends ReportTarget>(
  row: T,
  viewer?: PrivateUser | null,
): T {
  const { target_is_anonymous: _, ...rest } = row
  return { ...rest, target_user_id: visibleTargetUserId(row, viewer) } as T
}

/** Actions whose target can be the author of an anonymous post. */
const ADMIN_ONLY_TARGET_ACTIONS: ReadonlySet<string> = new Set([
  'warn',
  'resolve_appeal',
  'dismiss_appeal',
])

/**
 * A warning can be issued through a report on an anonymous post, and the author of one can appeal
 * its removal. The log does not record whether a post was anonymous, so only administrators see
 * whom any of these actions in a community modlog targeted, or which report a warning came from.
 */
export function maskModlogAdminOnlyTarget<
  T extends { action_type: string; target_user_id: string | null; report_id: string | null },
>(action: T, viewer: PrivateUser): T {
  if (!ADMIN_ONLY_TARGET_ACTIONS.has(action.action_type) || isAdminUser(viewer)) return action
  return action.action_type === 'warn'
    ? { ...action, target_user_id: null, report_id: null }
    : { ...action, target_user_id: null }
}
