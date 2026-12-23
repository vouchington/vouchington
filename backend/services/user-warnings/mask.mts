import { isAdminUser } from '@services/users/authorization'
import type { PrivateUser } from '@services/users/types'
import type { UserWarning } from './config.mts'

export type IssuedUserWarning = Omit<UserWarning, 'user_id' | 'case_id'> & {
  user_id: string | null
  case_id: string | null
}

/**
 * Only administrators see whom a warning from a report was issued to, and its case and report,
 * because the report's target can be the author of an anonymous post. The rule covers every report.
 */
export function maskIssuedUserWarning(
  warning: IssuedUserWarning,
  viewer: PrivateUser,
): IssuedUserWarning {
  if (warning.report_id === null || isAdminUser(viewer)) return warning
  return { ...warning, user_id: null, case_id: null, report_id: null }
}
