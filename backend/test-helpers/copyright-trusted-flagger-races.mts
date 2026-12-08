import type { PrivateUser } from '../services/users/types.mts'
import {
  recordCopyrightTrustedFlaggerChange,
  type CopyrightTrustedFlaggerChangeType,
} from '../services/copyright-notices/trusted-flaggers.mts'

/** Start two owned writers at once; the flagger row lock serializes them. */
export async function raceTestCopyrightTrustedFlaggerChanges(
  administrator: PrivateUser,
  flaggerId: string,
  changeType: CopyrightTrustedFlaggerChangeType,
) {
  return Promise.allSettled(
    ['First competing transition', 'Second competing transition'].map(reason =>
      recordCopyrightTrustedFlaggerChange(administrator, flaggerId, { changeType, reason }),
    ),
  )
}
