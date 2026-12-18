import createHttpError from 'http-errors'
import { AuthError } from '@vouchington/auth'
import { createPasskeyProtocol } from './protocol.mts'
import type { TransactionQuery } from '@data-stores/psql'
import { toPasskeyRegistrationOptions } from './options.mts'
import type { PublicPasskey } from './types.mts'
import type { PrivateUser } from '@voucha/types/entities/user'

type PasskeyUser = Pick<PrivateUser, 'id' | 'username'>

export async function getPasskeyRegistrationOptions(
  currentUser: PasskeyUser,
  deviceId: string,
  expectedOrigin: string,
) {
  const name = currentUser.username ?? currentUser.id
  const options = await createPasskeyProtocol({ expectedOrigin }).registration.createOptions(
    {
      id: currentUser.id,
      webAuthnUserId: Buffer.from(currentUser.id),
      name,
      displayName: name,
    },
    deviceId,
  )
  return toPasskeyRegistrationOptions(options)
}

export async function verifyPasskeyRegistration(
  currentUserId: string,
  deviceId: string,
  expectedOrigin: string,
  response: unknown,
  name?: string,
  options: { query?: TransactionQuery } = {},
): Promise<PublicPasskey> {
  const passkeyName = getPasskeyName(name)
  try {
    return await createPasskeyProtocol({ ...options, expectedOrigin }).registration.verify({
      userId: currentUserId,
      deviceId,
      expectedOrigin,
      response,
      context: passkeyName,
    })
  } catch (err) {
    if (err instanceof AuthError && err.code === 'challenge_expired') {
      throw createHttpError(400, 'Registration challenge expired or not found')
    }
    if (err instanceof AuthError && err.code === 'invalid_credentials') {
      throw createHttpError(400, 'Registration verification failed')
    }
    throw err
  }
}

function getPasskeyName(name?: string): string {
  const value = (name ?? 'My Passkey').trim()
  if (value.length === 0 || value.length > 100) {
    throw createHttpError(422, 'name must be 1–100 characters')
  }
  return value
}
