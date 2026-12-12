import { decodeProtectedHeader } from 'jose'
import {
  decodeJwt,
  signJwt,
  verifyJwt,
  validateUuidv7 as validateUUIDv7,
} from '@vouchington/session-jwt'
import { isValidDevicePayload, isValidSessionPayload } from './payload-validation.mts'
import { getResolvedKeySet } from './keys.mts'
import {
  SESSION_JWT_ISSUER,
  SESSION_JWT_PRIVATE_KEYS_ENV,
  DEVICE_TOKEN_AUDIENCE,
  SESSION_TOKEN_AUDIENCE,
  type JwtSignOptions,
  type JwtRuntimeOptions,
  type DeviceTokenPayload,
  type SessionTokenPayload,
} from './types.mts'
export function decodeSessionJwt(token: string): SessionTokenPayload | null {
  const payload = decodeJwt(token)
  return payload && isValidSessionPayload(payload) ? payload : null
}
export function decodeDeviceJwt(token: string): DeviceTokenPayload | null {
  const payload = decodeJwt(token)
  return payload && isValidDevicePayload(payload) ? payload : null
}

export async function signDeviceJwt(
  payload: DeviceTokenPayload,
  options: JwtSignOptions,
): Promise<string> {
  validateUUIDv7(payload.did)
  if (payload.refresh_uid !== undefined) validateUUIDv7(payload.refresh_uid)
  const keySet = await getResolvedKeySet(options)
  const signingKey = keySet.privateKeys[0]
  if (!signingKey) throw new Error(`${SESSION_JWT_PRIVATE_KEYS_ENV} must be configured for signing`)
  return signJwt(payload, {
    keySet,
    issuer: options.issuer ?? SESSION_JWT_ISSUER,
    audience: DEVICE_TOKEN_AUDIENCE,
    expiresIn: options.expiresIn,
    ...(options.issuedAt === undefined ? {} : { issuedAt: options.issuedAt }),
  })
}

export async function signSessionJwt(
  payload: SessionTokenPayload,
  options: JwtSignOptions,
): Promise<string> {
  validateUUIDv7(payload.did)
  validateUUIDv7(payload.sid)
  if (payload.uid !== null) {
    validateUUIDv7(payload.uid)
    if (payload.client === undefined) throw new Error('Missing session client')
  }
  const keySet = await getResolvedKeySet(options)
  const signingKey = keySet.privateKeys[0]
  if (!signingKey) throw new Error(`${SESSION_JWT_PRIVATE_KEYS_ENV} must be configured for signing`)
  return signJwt(payload, {
    keySet,
    issuer: options.issuer ?? SESSION_JWT_ISSUER,
    audience: SESSION_TOKEN_AUDIENCE,
    expiresIn: options.expiresIn,
    ...(options.issuedAt === undefined ? {} : { issuedAt: options.issuedAt }),
  })
}

function hasValidHeader(token: string): boolean {
  try {
    return decodeProtectedHeader(token).kid !== ''
  } catch {
    return false
  }
}

export async function verifyDeviceJwt(
  token: string,
  options?: JwtRuntimeOptions,
): Promise<DeviceTokenPayload | null> {
  if (!hasValidHeader(token)) return null
  const keySet = await getResolvedKeySet(options)
  try {
    return await verifyJwt(token, {
      keySet,
      issuer: options?.issuer ?? SESSION_JWT_ISSUER,
      audience: DEVICE_TOKEN_AUDIENCE,
      validatePayload: isValidDevicePayload,
    })
  } catch {
    return null
  }
}

export async function verifySessionJwt(
  token: string,
  options?: JwtRuntimeOptions,
): Promise<SessionTokenPayload | null> {
  if (!hasValidHeader(token)) return null
  const keySet = await getResolvedKeySet(options)
  try {
    return await verifyJwt(token, {
      keySet,
      issuer: options?.issuer ?? SESSION_JWT_ISSUER,
      audience: SESSION_TOKEN_AUDIENCE,
      validatePayload: isValidSessionPayload,
    })
  } catch {
    return null
  }
}
