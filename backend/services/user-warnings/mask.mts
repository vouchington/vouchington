import { isAdminUser } from '@services/users/authorization'
import type { PrivateUser } from '@services/users/types'
import type { CreatedUserWarning, UserWarning } from './config.mts'

export type IssuedUserWarning = Omit<UserWarning, 'user_id' | 'case_id'> & {
  user_id: string | null
  case_id: string | null
}

/**
 * Only administrators see whom a warning from a report was issued to, and its case and report,
 * because the report's target can be the author of an anonymous post. The rule covers every report.
 */
export function maskIssuedUserWarning(
  warning: CreatedUserWarning,
  viewer: PrivateUser,
): IssuedUserWarning {
  const { is_from_report, ...issued } = warning
  if (!is_from_report || isAdminUser(viewer)) return issued
  return { ...issued, user_id: null, case_id: null, report_id: null }
}

/** The community surfaces also keep the warned user's ID and the case from non-administrators. */
export function maskCommunityIssuedUserWarning(
  warning: CreatedUserWarning,
  viewer: PrivateUser,
): IssuedUserWarning {
  const masked = maskIssuedUserWarning(warning, viewer)
  return isAdminUser(viewer) ? masked : { ...masked, user_id: null, case_id: null }
}
