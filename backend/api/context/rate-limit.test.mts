import type { IncomingMessage } from 'node:http'
import type { Context } from '@jongleberry/api-server'
import { randomBytes, randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { sessionValkeyClient } from '@data-stores/valkey/clients'
import { markAuthenticatedOriginRequest } from '@modules/request-client-info/authenticated-origin'
import { markVerifiedSessionCredential } from '@modules/request-client-info/session-credential'
import { runWithSessionRequestContext } from '@modules/request-client-info'
import { recordBotChallengeClearance } from '@services/captcha/bot-challenge-clearance'
import { routeRateLimitConfig } from '@services/route-rate-limits/config'
import { BOT_CHALLENGE_ACTION_TAG, BOT_CHALLENGE_REQUIRED } from '@ts-shared/utils/bot-challenge'
import { overrideUncheckedDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import {
  enforceLowScoreBotChallenge,
  markEnforcesLowScoreBotChallenge,
} from '../bot-challenge.mts'
import applyRateLimitContext from './rate-limit.mts'

function getExtensions() {
  const extend = vi.fn<VitestLooseMock>()
  applyRateLimitContext({ extend } as never)
  const [extensions] = extend.mock.calls[0]
  return extensions
}

function uniqueTestIpv6(): string {
  const bytes = randomBytes(8)
  const groups = Array.from({ length: 4 }, (_, index) =>
    bytes.readUInt16BE(index * 2).toString(16),
  )
  return `2001:db8::${groups.join(':')}`
}

function botChallengeClearanceKey(sessionId: string): string {
  return `bot-challenge-clearance:session:${sessionId}`
}

describe('rate-limit context bot challenge marking', () => {
  const clearanceKeys: string[] = []
  const restores: Array<() => void> = []

  afterEach(async () => {
    vi.unstubAllEnvs()
    while (restores.length > 0) restores.pop()?.()
    if (clearanceKeys.length > 0) await sessionValkeyClient.unlink(clearanceKeys.splice(0))
  })

  it('marks a request missing its low-score bot challenge so later session clearance cannot bypass enforcement', async () => {
    vi.stubEnv('SKIP_CAPTCHA_VERIFICATION', 'false')
    restores.push(
      overrideUncheckedDynamicConfigFieldsForTest(routeRateLimitConfig, { enabled: true }),
    )

    const did = randomUUID()
    const sid = randomUUID()
    const uid = randomUUID()
    clearanceKeys.push(botChallengeClearanceKey(sid))

    const req = {
      method: 'POST',
      headers: { 'x-voucha-bot-score': '7' },
    } as unknown as IncomingMessage
    markAuthenticatedOriginRequest(req)
    markVerifiedSessionCredential(req)

    const ctx = {
      ...getExtensions(),
      req,
      ip: uniqueTestIpv6(),
      hasVerifiedRequestSignature: () => false,
      verifyAttestedRequestSignature: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
      getDeviceTokenData: async () => ({ did }),
      getSessionTokenData: async () => ({ did, sid, uid }),
    } as unknown as Context

    markEnforcesLowScoreBotChallenge(ctx)

    const check = await runWithSessionRequestContext(null, () =>
      ctx.prepareRouteRateLimit('POST:/api/v1/posts'),
    )
    expect(check).not.toBeNull()
    expect(check).toMatchObject({ result: { limited: false } })

    await recordBotChallengeClearance(sid, 300)

    await expect(
      runWithSessionRequestContext(null, () => enforceLowScoreBotChallenge(ctx)),
    ).rejects.toMatchObject({
      status: 403,
      code: BOT_CHALLENGE_REQUIRED,
      action: BOT_CHALLENGE_ACTION_TAG,
    })
  })
})
