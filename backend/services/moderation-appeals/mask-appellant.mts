import { canViewAnonymousAuthor } from '@services/users/can-view-anonymous-author'
import { isAdminUser } from '@services/users/authorization'
import type { PrivateUser } from '@services/users/types'
import type { ModerationActorSummary } from './types.mts'

/** Who an appeal is read for. `system` is for server work that never answers a person. */
export type AppealViewer = PrivateUser | 'system' | null

type AppellantFields = {
  appellant_user_id: string | null
  appellant?: ModerationActorSummary | null
  staff_context?: { appellant: ModerationActorSummary | null }
}

/**
 * Applies the anonymous author rule to an appeal over an anonymous post, whose appellant is its
 * author, and drops the flag the query read for it. The appellant is hidden when no viewer is given.
 */
export function maskAnonymousAppellant<T extends AppellantFields>(
  row: T & { post_is_anonymous?: boolean | null },
  viewer?: AppealViewer,
): T {
  const { post_is_anonymous, ...appeal } = row
  const hidden =
    post_is_anonymous === true &&
    viewer !== 'system' &&
    !canViewAnonymousAuthor({ created_by_id: row.appellant_user_id }, viewer)
  if (!hidden) return appeal as unknown as T
  return {
    ...appeal,
    appellant_user_id: null,
    ...(appeal.appellant ? { appellant: null } : {}),
    ...(appeal.staff_context
      ? { staff_context: { ...appeal.staff_context, appellant: null } }
      : {}),
  } as unknown as T
}

/**
 * A warning issued through a report shares that report's case, so the case on a warning appeal
 * would name the reported post's author. Only administrators see it.
 */
export function maskWarningAppealCase<
  T extends { case_id: string | null; user_warning_id: string | null },
>(appeal: T, viewer?: AppealViewer): T {
  if (appeal.user_warning_id === null || viewer === 'system') return appeal
  return viewer && isAdminUser(viewer) ? appeal : { ...appeal, case_id: null }
}
