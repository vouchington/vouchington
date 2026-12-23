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

/**
 * A warning can be issued through a report on an anonymous post, so only administrators see whom
 * any warn action in a community modlog targeted.
 */
export function maskModlogWarnTarget<
  T extends { action_type: string; target_user_id: string | null },
>(action: T, viewer: PrivateUser): T {
  return action.action_type === 'warn' && !isAdminUser(viewer)
    ? { ...action, target_user_id: null }
    : action
}
