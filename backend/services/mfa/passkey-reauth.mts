import { write } from '@data-stores/psql'
import {
  getPasskeyReAuthOptions,
  takePasskeyReAuthChallenge,
  verifyPasskeyReAuth,
} from '@services/passkeys'
import { v7 as uuidv7 } from 'uuid'
import { assertReadableAccountSession, withLiveAccountSession } from './active-account-session.mts'
import { createReAuthToken } from './re-auth.mts'

type ReAuthSession = { deviceId: string; sessionId: string; passkeyId: string }

/** Takes no lock, because completion checks the session and the passkey again under one. */
export async function beginPasskeyReAuth(
  currentUserId: string,
  session: ReAuthSession & { expectedOrigin: string },
) {
  const { deviceId, sessionId, passkeyId, expectedOrigin } = session
  const flowId = uuidv7()
  await assertReadableAccountSession(currentUserId, { sid: sessionId, did: deviceId }, write, false)
  const options = await getPasskeyReAuthOptions(currentUserId, deviceId, expectedOrigin, {
    sessionId,
    flowId,
    passkeyId,
  })
  return { flow_id: flowId, options }
}

/** A fresh hardware assertion grants an account-change proof, without changing session MFA. */
export async function completePasskeyReAuth(
  currentUserId: string,
  session: ReAuthSession & { flowId: string; expectedOrigin: string; response: unknown },
): Promise<string> {
  const { deviceId, sessionId, passkeyId, flowId, expectedOrigin, response } = session
  const accountSession = { sid: sessionId, did: deviceId }
  const scope = { sessionId, flowId, passkeyId }
  // Taken before the transaction, so Valkey never runs under the account lock.
  const challenge = await takePasskeyReAuthChallenge(currentUserId, deviceId, scope)
  return withLiveAccountSession(currentUserId, accountSession, async query => {
    await verifyPasskeyReAuth(currentUserId, deviceId, expectedOrigin, response, {
      ...scope,
      challenge,
      query,
    })
    return createReAuthToken(currentUserId, accountSession, query)
  })
}
