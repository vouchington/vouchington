import { isAdminUser } from '@services/users/authorization'
import type { PrivateUser } from '@services/users/types'
import type { UserWarning } from './config.mts'

export type IssuedUserWarning = Omit<UserWarning, 'user_id' | 'case_id'> & {
  user_id: string | null
  case_id: string | null
}

/**
 * A warning issued through a report names that report's target, which can be the author of an
 * anonymous post. Only administrators see the link. It is cut for every report, because cutting it
 * for anonymous posts alone would show which they are.
 */
export function maskIssuedUserWarning(
  warning: IssuedUserWarning,
  viewer: PrivateUser,
): IssuedUserWarning {
  if (warning.report_id === null || isAdminUser(viewer)) return warning
  return { ...warning, user_id: null, case_id: null, report_id: null }
}

/** A listed warning already names the user asked about, so only the report is withheld. */
export function maskListedUserWarning<T extends { report_id: string | null }>(
  warning: T,
  viewer?: PrivateUser | null,
): T {
  return viewer && isAdminUser(viewer) ? warning : { ...warning, report_id: null }
}
