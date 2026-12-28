import type { Context } from '@jongleberry/api-server'
import { getTrustedCloudflareBotScore } from '@modules/request-client-info/cloudflare-bot-score'
import { hasVerifiedSessionCredential } from '@modules/request-client-info/session-credential'
import { getOptionalRequestOrigin } from '@modules/request-client-info'
import {
  isAppAttestationEnabled,
  isAttestationRequiredForBypass,
  getRequestSigningMode,
} from '@services/app-attestation'
import { isTurnstileAlwaysApprove } from '@services/captcha'
import { getBotChallengeClearanceSeconds } from '@services/captcha/bot-challenge-config'
import { hasBotChallengeClearance } from '@services/captcha/bot-challenge-clearance'
import { VOUCHA_BOT_CHALLENGE_TOKEN_HEADER } from '@ts-shared/utils/bot-challenge'

const LOW_BOT_SCORE_MAX = 29
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

export function shouldRequireLowScoreBotChallenge(ctx: Context): boolean {
  const origin = getOptionalRequestOrigin()
  if (origin && origin.credential !== 'session') return false
  if (!hasVerifiedSessionCredential(ctx.req)) return false
  const score = getTrustedCloudflareBotScore(ctx.req)
  if (score === undefined || score > LOW_BOT_SCORE_MAX) return false
  return MUTATING_METHODS.has(ctx.req.method?.toUpperCase() ?? 'GET')
}

function isAttestedSignatureBypass(deviceClass: string | undefined): boolean {
  return (
    deviceClass === 'attested' &&
    isAppAttestationEnabled() &&
    isAttestationRequiredForBypass() &&
    getRequestSigningMode() !== 'off'
  )
}

export async function isMissingLowScoreBotChallenge(
  ctx: Context,
  options: { sessionId?: string; userId?: string; deviceClass?: string },
  enforced: boolean,
): Promise<boolean> {
  if (!enforced || !options.userId || !options.sessionId) return false
  if (!shouldRequireLowScoreBotChallenge(ctx)) return false
  if (process.env.SKIP_CAPTCHA_VERIFICATION === 'true' || isTurnstileAlwaysApprove()) return false
  if (isAttestedSignatureBypass(options.deviceClass)) return false
  if (ctx.req.headers[VOUCHA_BOT_CHALLENGE_TOKEN_HEADER] !== undefined) return false
  const clearanceSeconds = getBotChallengeClearanceSeconds()
  return !(clearanceSeconds > 0 && (await hasBotChallengeClearance(options.sessionId)))
}
