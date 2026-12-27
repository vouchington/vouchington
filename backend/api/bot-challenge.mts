import type { Context } from '@jongleberry/api-server'
import createHttpError from 'http-errors'
import { getTrustedCloudflareBotScore } from '@modules/request-client-info/cloudflare-bot-score'
import { hasVerifiedSessionCredential } from '@modules/request-client-info/session-credential'
import { getOptionalRequestOrigin } from '@modules/request-client-info'
import { BOT_CHALLENGE_REQUIRED } from '@modules/on-error/error-codes'
import {
  isAppAttestationEnabled,
  isAttestationRequiredForBypass,
  getRequestSigningMode,
} from '@services/app-attestation'
import { isTurnstileAlwaysApprove, verifyCaptchaOrAttestation } from '@services/captcha'
import { getBotChallengeClearanceSeconds } from '@services/captcha/bot-challenge-config'
import {
  hasBotChallengeClearance,
  recordBotChallengeClearance,
} from '@services/captcha/bot-challenge-clearance'
import {
  BOT_CHALLENGE_ACTION_TAG,
  BOT_CHALLENGE_NATIVE_PROOF,
  VOUCHA_BOT_CHALLENGE_APP_ATTEST_ASSERTION_HEADER,
  VOUCHA_BOT_CHALLENGE_APP_ATTEST_CHALLENGE_ID_HEADER,
  VOUCHA_BOT_CHALLENGE_APP_ATTEST_KEY_ID_HEADER,
  VOUCHA_BOT_CHALLENGE_TOKEN_HEADER,
} from '@ts-shared/utils/bot-challenge'

const LOW_BOT_SCORE_MAX = 29
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])
const verificationByRequest = new WeakMap<object, Promise<void>>()
const enforcesBotChallengeContexts = new WeakSet<Context>()
const mustRejectMissingBotChallengeRequests = new WeakSet<object>()

export function markEnforcesLowScoreBotChallenge(ctx: Context): void {
  enforcesBotChallengeContexts.add(ctx)
}

export function enforcesLowScoreBotChallenge(ctx: Context): boolean {
  return enforcesBotChallengeContexts.has(ctx)
}

export function markMustRejectMissingBotChallenge(req: object): void {
  mustRejectMissingBotChallengeRequests.add(req)
}

export async function isMissingLowScoreBotChallenge(
  ctx: Context,
  options: { sessionId?: string; userId?: string; deviceClass?: string },
): Promise<boolean> {
  if (!enforcesLowScoreBotChallenge(ctx)) return false
  if (!options.userId || !options.sessionId) return false
  const origin = getOptionalRequestOrigin()
  if (origin && origin.credential !== 'session') return false
  if (!hasVerifiedSessionCredential(ctx.req)) return false
  const score = getTrustedCloudflareBotScore(ctx.req)
  if (score === undefined || score > LOW_BOT_SCORE_MAX) return false
  if (!MUTATING_METHODS.has(ctx.req.method?.toUpperCase() ?? 'GET')) return false
  if (process.env.SKIP_CAPTCHA_VERIFICATION === 'true' || isTurnstileAlwaysApprove()) return false
  if (
    options.deviceClass === 'attested' &&
    isAppAttestationEnabled() &&
    isAttestationRequiredForBypass() &&
    getRequestSigningMode() !== 'off'
  ) {
    return false
  }
  if (ctx.req.headers[VOUCHA_BOT_CHALLENGE_TOKEN_HEADER] !== undefined) return false
  const clearanceSeconds = getBotChallengeClearanceSeconds()
  if (clearanceSeconds > 0 && (await hasBotChallengeClearance(options.sessionId))) return false
  return true
}

type BotChallengeRequiredError = Error & {
  action: typeof BOT_CHALLENGE_ACTION_TAG
  code: typeof BOT_CHALLENGE_REQUIRED
  status: number
}

export async function enforceLowScoreBotChallenge(ctx: Context): Promise<void> {
  if (mustRejectMissingBotChallengeRequests.has(ctx.req)) {
    throw createBotChallengeRequiredError()
  }
  const origin = getOptionalRequestOrigin()
  if (origin && origin.credential !== 'session') return
  if (!hasVerifiedSessionCredential(ctx.req)) return
  const score = getTrustedCloudflareBotScore(ctx.req)
  if (score === undefined || score > LOW_BOT_SCORE_MAX) return
  if (!MUTATING_METHODS.has(ctx.req.method?.toUpperCase() ?? 'GET')) return

  const existing = verificationByRequest.get(ctx.req)
  if (existing) return existing
  const verification = verifyLowScoreProofOrClearance(ctx)
  verificationByRequest.set(ctx.req, verification)
  return verification
}

async function verifyLowScoreProofOrClearance(ctx: Context): Promise<void> {
  await ctx.verifyAttestedRequestSignature()
  const clearanceSeconds = getBotChallengeClearanceSeconds()
  const { sid } = await ctx.getSessionTokenData()
  const tokenHeader = ctx.req.headers[VOUCHA_BOT_CHALLENGE_TOKEN_HEADER]
  if (clearanceSeconds > 0 && tokenHeader === undefined && (await hasBotChallengeClearance(sid)))
    return

  const token = singleHeader(tokenHeader)
  const useNativeChallenge = token === BOT_CHALLENGE_NATIVE_PROOF
  await verifyCaptchaOrAttestation(
    ctx,
    { [VOUCHA_BOT_CHALLENGE_TOKEN_HEADER]: useNativeChallenge ? undefined : token },
    {
      actionTag: BOT_CHALLENGE_ACTION_TAG,
      fieldNames: [VOUCHA_BOT_CHALLENGE_TOKEN_HEADER],
      createMissingTokenError: createBotChallengeRequiredError,
      nativeChallengeHeaders: useNativeChallenge
        ? {
            assertion: singleHeader(
              ctx.req.headers[VOUCHA_BOT_CHALLENGE_APP_ATTEST_ASSERTION_HEADER],
            ),
            challengeId: singleHeader(
              ctx.req.headers[VOUCHA_BOT_CHALLENGE_APP_ATTEST_CHALLENGE_ID_HEADER],
            ),
            keyId: singleHeader(ctx.req.headers[VOUCHA_BOT_CHALLENGE_APP_ATTEST_KEY_ID_HEADER]),
          }
        : null,
    },
  )
  if (clearanceSeconds > 0) await recordBotChallengeClearance(sid, clearanceSeconds)
}

export function isBotChallengeRequiredError(error: unknown): error is BotChallengeRequiredError {
  return (
    error instanceof Error &&
    'status' in error &&
    error.status === 403 &&
    'code' in error &&
    error.code === BOT_CHALLENGE_REQUIRED &&
    'action' in error &&
    error.action === BOT_CHALLENGE_ACTION_TAG
  )
}

function createBotChallengeRequiredError() {
  return createHttpError(403, 'Bot challenge required', {
    action: BOT_CHALLENGE_ACTION_TAG,
    code: BOT_CHALLENGE_REQUIRED,
  })
}

function singleHeader(value: string | string[] | undefined): string | undefined {
  return typeof value === 'string' ? value : undefined
}
