import type { Context } from '@jongleberry/api-server'
import createHttpError from 'http-errors'
import { BOT_CHALLENGE_REQUIRED } from '@modules/on-error/error-codes'
import { verifyCaptchaOrAttestation } from '@services/captcha'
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
import {
  isMissingLowScoreBotChallenge as checkMissingLowScoreBotChallenge,
  shouldRequireLowScoreBotChallenge,
} from './bot-challenge-admission.mts'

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

export function isMissingLowScoreBotChallenge(
  ctx: Context,
  options: { sessionId?: string; userId?: string; deviceClass?: string },
): Promise<boolean> {
  return checkMissingLowScoreBotChallenge(ctx, options, enforcesLowScoreBotChallenge(ctx))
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
  if (!shouldRequireLowScoreBotChallenge(ctx)) return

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
