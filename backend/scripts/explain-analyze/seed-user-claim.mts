import { v7 } from 'uuid'
import { createDeviceAndSessionTokens } from '@services/jwt-session'
import { withActiveAccountSession } from '@services/mfa/active-account-session'
import { createReAuthToken } from '@services/mfa/re-auth'
import { seedUser } from './run-support.mts'

/** A proof is spent once, so each confirmed call needs its own session and proof. */
export async function seedUserClaim() {
  const tokens = await createDeviceAndSessionTokens({
    uid: seedUser.id,
    did: v7(),
    deviceContext: { user_agent: 'explain-analyze' },
  })
  const session = { sid: tokens.sessionToken.payload.sid, did: tokens.deviceToken.payload.did }
  const reAuthToken = await withActiveAccountSession(seedUser.id, session, query =>
    createReAuthToken(seedUser.id, session, query),
  )
  return { userId: seedUser.id, session, reAuthToken }
}
