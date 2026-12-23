import createHttpError from 'http-errors'
import { AuthError } from '@vouchington/auth'
import { getPasskeyByCredentialId } from './get.mts'
import { toPasskeyAuthenticationOptions } from './options.mts'
import type { TransactionQuery } from '@data-stores/psql'
import { getAndDeleteChallenge } from './challenges.mts'
import { createPasskeyProtocol, passkeyReAuthChallengeKey } from './protocol.mts'

export async function getPasskeyAuthenticationOptions(
  userId: string,
  deviceId: string,
  expectedOrigin: string,
) {
  try {
    return toPasskeyAuthenticationOptions(
      await createPasskeyProtocol({ expectedOrigin }).authentication.createOptions(
        userId,
        deviceId,
      ),
    )
  } catch (err) {
    if (err instanceof AuthError && err.code === 'invalid_request') {
      throw createHttpError(400, 'No passkeys registered for this user')
    }
    throw err
  }
}

export async function verifyPasskeyAuthentication(
  userId: string,
  deviceId: string,
  expectedOrigin: string,
  response: unknown,
): Promise<{ verified: boolean; passkeyId: string }> {
  try {
    const result = await createPasskeyProtocol({ expectedOrigin }).authentication.verify({
      userId,
      deviceId,
      expectedOrigin,
      response,
    })
    return { verified: true, passkeyId: result.passkeyId }
  } catch (err) {
    if (!(err instanceof AuthError)) throw err
    if (err.code === 'challenge_expired') {
      throw createHttpError(400, 'Authentication challenge expired or not found')
    }
    if (err.code !== 'invalid_credentials') throw err
  }

  const responseObj = response as { id?: string }
  if (!responseObj.id) throw createHttpError(400, 'Invalid authentication response')

  const passkey = await getPasskeyByCredentialId(responseObj.id)
  if (!passkey || passkey.userId !== userId) {
    throw createHttpError(400, 'Passkey not found')
  }
  return { verified: false, passkeyId: passkey.id }
}

type ReAuthScope = { sessionId: string; flowId: string; passkeyId: string }

export async function getPasskeyReAuthOptions(
  currentUserId: string,
  deviceId: string,
  expectedOrigin: string,
  scope: ReAuthScope,
) {
  const protocol = createPasskeyProtocol({
    expectedOrigin,
    reAuth: { ...scope, currentUserId },
  })
  return toPasskeyAuthenticationOptions(
    await protocol.authentication.createOptions(currentUserId, deviceId),
  )
}

/** Call before the transaction that verifies the assertion; a challenge can be taken once. */
export async function takePasskeyReAuthChallenge(
  currentUserId: string,
  deviceId: string,
  scope: ReAuthScope,
): Promise<string | null> {
  return getAndDeleteChallenge(passkeyReAuthChallengeKey(currentUserId, deviceId, scope))
}

export async function verifyPasskeyReAuth(
  currentUserId: string,
  deviceId: string,
  expectedOrigin: string,
  response: unknown,
  scope: ReAuthScope & { challenge: string | null; query: TransactionQuery },
): Promise<void> {
  const { query, challenge, ...identity } = scope
  const protocol = createPasskeyProtocol({
    expectedOrigin,
    query,
    reAuthChallenge: challenge,
    reAuth: { ...identity, currentUserId },
  })
  try {
    await protocol.authentication.verify({
      userId: currentUserId,
      deviceId,
      expectedOrigin,
      response,
    })
  } catch (err) {
    if (err instanceof AuthError)
      throw createHttpError(401, 'Passkey reauthentication failed', { cause: err })
    throw err
  }
  // Nonresident credentials may omit userHandle. A supplied handle must match registration.
  const userHandle = (response as { response?: { userHandle?: unknown } })?.response?.userHandle
  if (
    userHandle !== undefined &&
    userHandle !== null &&
    userHandle !== Buffer.from(currentUserId).toString('base64url')
  ) {
    throw createHttpError(401, 'Passkey belongs to another user')
  }
}
