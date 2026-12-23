import {
  consumeAuthenticationChallenge,
  putAuthenticationChallenge,
} from '@services/authentication-challenges'
// Canonical definition lives in @voucha/types/entities/app-attestation — re-exported here for
// call-site stability across the existing @services/app-attestation importers.
import type { AppAttestChallengeType } from '@voucha/types/entities/app-attestation'

export type { AppAttestChallengeType }

const CHALLENGE_TTL_SECONDS = 300 // 5 minutes
const KEY_PREFIX = 'app-attest-challenge'

export async function storeAppAttestChallenge(
  type: AppAttestChallengeType,
  key: string,
  challenge: string,
): Promise<void> {
  await putAuthenticationChallenge(`${KEY_PREFIX}:${type}:${key}`, challenge, CHALLENGE_TTL_SECONDS)
}

export async function getAndDeleteAppAttestChallenge(
  type: AppAttestChallengeType,
  key: string,
): Promise<string | null> {
  return consumeAuthenticationChallenge(`${KEY_PREFIX}:${type}:${key}`)
}
