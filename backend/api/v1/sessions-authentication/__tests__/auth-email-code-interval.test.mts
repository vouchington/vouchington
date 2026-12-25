import { randomInt, randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createTestUser,
  createTestBlacklistSource,
  createUniqueTestEmail,
  insertTestDomainBlacklist,
  overrideDynamicConfigFieldsForTest,
} from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { TEST_CAPTCHA_TOKEN } from '@voucha/test-helpers/captcha/test-captcha-token'
import { installEmailDomainDnsMock } from '@voucha/test-helpers/email-domain-dns'
import { emails } from '@queues/emails/queues'
import { RateLimiter } from '@data-stores/valkey-rate-limiter'
import { addDomainsToEmailBloomFilter } from '@services/urls-domains-blacklist'
import { emailAuthLimitsConfig } from '@services/users/email-auth-limits-config'
import {
  bindReAuthEmailCodeRequestSlot,
  releaseReAuthEmailCodeRequestSlot,
  reserveEmailCodeRequestSlot,
} from '@services/users/email-auth-rate-limits'

const loginTokens = '/api/v1/auth/email-address/tokens'
const reAuthTokens = '/api/v1/auth/mfa/re-auth/email/tokens'
const reAuthVerification = '/api/v1/auth/mfa/re-auth/email/verification'

type TestRequest = ReturnType<typeof createRequest>

// Each createRequest() agent sends its own unique test IP, so these requests never share the
// per-IP token limit with another file running at the same time.
function postLogin(req: TestRequest, emailAddress: string) {
  return req.post(loginTokens).send({ emailAddress, cf_turnstile_response: TEST_CAPTCHA_TOKEN })
}

function lastReAuthToken(enqueue: { mock: { calls: unknown[][] } }): string {
  const sent = enqueue.mock.calls.filter(([name]) => name === 'processSendReauthenticationToken')
  const data = sent.at(-1)?.[1] as { variables: { token: string } } | undefined
  if (!data) throw new Error('No re-authentication code was enqueued')
  return data.variables.token
}

function enableInterval(seconds = 60) {
  overrideDynamicConfigFieldsForTest(emailAuthLimitsConfig, {
    code_request_min_interval_seconds: seconds,
  })
}

describe('email code request spacing', () => {
  installEmailDomainDnsMock()

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('refuses a second login code for the same email inside the interval', async () => {
    enableInterval()
    const emailAddress = createUniqueTestEmail('interval')
    const enqueue = vi.spyOn(emails, 'add')
    const req = createRequest()

    const first = await postLogin(req, emailAddress).expect(200)
    expect(first.body).toEqual({ email_address: emailAddress, resend_after_seconds: 60 })
    expect(enqueue).toHaveBeenCalledTimes(1)

    const second = await postLogin(req, emailAddress).expect(429)
    expect(Number(second.headers['retry-after'])).toBeGreaterThan(0)
    expect(Number(second.headers['retry-after'])).toBeLessThanOrEqual(60)
    expect(enqueue).toHaveBeenCalledTimes(1)
  })

  it('answers a refused request with a stable code and sends nothing', async () => {
    enableInterval()
    const emailAddress = createUniqueTestEmail('code')
    const enqueue = vi.spyOn(emails, 'add')
    const req = createRequest()
    await postLogin(req, emailAddress).expect(200)
    const sent = enqueue.mock.calls.length

    const refused = await postLogin(req, emailAddress).expect(429)
    expect(refused.body.code).toBe('email_code_recently_sent')
    expect(enqueue).toHaveBeenCalledTimes(sent)
  })

  it('does not spend the interval on an address that fails validation', async () => {
    enableInterval()
    await createTestBlacklistSource({
      type: 'email',
      name: 'test-email-blacklist',
      url: 'https://example.com/email-blacklist.txt',
    })
    const blockDomain = `blocked-interval-${randomInt(1e9)}.com`
    await insertTestDomainBlacklist(blockDomain, 'test-email-blacklist')
    await addDomainsToEmailBloomFilter([blockDomain])
    const emailAddress = `user@${blockDomain}`
    const req = createRequest()

    await postLogin(req, emailAddress).expect(422)
    await postLogin(req, emailAddress).expect(422)
  })

  it('does not slow a different email', async () => {
    enableInterval()
    const req = createRequest()
    await postLogin(req, createUniqueTestEmail('first')).expect(200)
    await postLogin(req, createUniqueTestEmail('second')).expect(200)
  })

  it('turns spacing off when the interval is zero', async () => {
    enableInterval(0)
    const emailAddress = createUniqueTestEmail('off')
    const req = createRequest()
    const first = await postLogin(req, emailAddress).expect(200)
    expect(first.body.resend_after_seconds).toBe(0)
    await postLogin(req, emailAddress).expect(200)
  })

  it('spaces re-authentication codes per session', async () => {
    enableInterval()
    const enqueue = vi.spyOn(emails, 'add')
    const [user, otherUser] = await Promise.all([createTestUser(), createTestUser()])
    const req = createRequest()
    await req.authenticateAs(user)

    const first = await req.post(reAuthTokens).expect(200)
    expect(first.body.resend_after_seconds).toBe(60)
    const sentAfterFirst = enqueue.mock.calls.length

    const second = await req.post(reAuthTokens).expect(429)
    expect(Number(second.headers['retry-after'])).toBeGreaterThan(0)
    expect(second.body.code).toBe('email_code_recently_sent')
    expect(enqueue).toHaveBeenCalledTimes(sentAfterFirst)

    const otherReq = createRequest()
    await otherReq.authenticateAs(otherUser)
    await otherReq.post(reAuthTokens).expect(200)
  })

  it('frees the re-authentication interval once its code is verified, not before', async () => {
    enableInterval()
    const enqueue = vi.spyOn(emails, 'add')
    const user = await createTestUser()
    const req = createRequest()
    await req.authenticateAs(user)

    await req.post(reAuthTokens).expect(200)
    const issued = lastReAuthToken(enqueue)

    await req
      .post(reAuthVerification)
      .send({ code: issued === '000000' ? '111111' : '000000' })
      .expect(401)
    await req.post(reAuthTokens).expect(429)

    await req.post(reAuthVerification).send({ code: issued }).expect(200)
    const second = await req.post(reAuthTokens).expect(200)
    expect(second.body.resend_after_seconds).toBe(60)
    await req.post(reAuthTokens).expect(429)
    await req
      .post(reAuthVerification)
      .send({ code: lastReAuthToken(enqueue) })
      .expect(200)
  })

  it('returns the proof even when the interval cannot be released', async () => {
    enableInterval()
    const enqueue = vi.spyOn(emails, 'add')
    const user = await createTestUser()
    const req = createRequest()
    await req.authenticateAs(user)
    await req.post(reAuthTokens).expect(200)
    vi.spyOn(RateLimiter.prototype, 'delete').mockRejectedValue(new Error('Valkey is unavailable'))

    const verified = await req
      .post(reAuthVerification)
      .send({ code: lastReAuthToken(enqueue) })
      .expect(200)

    expect(verified.body.re_auth_token).toEqual(expect.any(String))
    await req.post(reAuthTokens).expect(429)
  })

  it('keeps a newer interval slot when an older code is released', async () => {
    enableInterval()
    const sessionId = randomUUID()
    await reserveEmailCodeRequestSlot('reauth', sessionId)
    await bindReAuthEmailCodeRequestSlot(sessionId, 'newer-code')

    await releaseReAuthEmailCodeRequestSlot(sessionId, 'older-code')
    await expect(reserveEmailCodeRequestSlot('reauth', sessionId)).rejects.toMatchObject({
      status: 429,
    })

    await releaseReAuthEmailCodeRequestSlot(sessionId, 'newer-code')
    await expect(reserveEmailCodeRequestSlot('reauth', sessionId)).resolves.toEqual({
      resendAfterSeconds: 60,
    })
  })
})
