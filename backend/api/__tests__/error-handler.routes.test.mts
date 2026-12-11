import { describe, it, expect, afterEach, vi } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestUser } from '@voucha/test-helpers'
import { createCodedError } from '@vouchington/sentry'
import { CONTRIBUTION_QUOTA_EXCEEDED, POSTING_COOLDOWN } from '@modules/on-error/error-codes'
import app from '@voucha/api/app'

app.route('/api/v1/__tests__/error-handler-boom').get(() => {
  throw Object.assign(new Error('sensitive internal detail'), { status: 500 })
})

app.route('/api/v1/__tests__/error-handler-statusless').get(() => {
  throw new Error('sensitive internal detail')
})

app.route('/api/v1/__tests__/error-handler-string').get(() => {
  const thrown: unknown = 'sensitive internal detail'
  // oxlint-disable-next-line typescript/prefer-promise-reject-errors -- The HTTP handler must sanitize arbitrary thrown JS values.
  return Promise.reject(thrown)
})

app.route('/api/v1/__tests__/error-handler-null').get(() => {
  const thrown: null = null
  // oxlint-disable-next-line typescript/prefer-promise-reject-errors -- Null rejection is an explicit HTTP middleware boundary case.
  return Promise.reject(thrown)
})

app.route('/api/v1/__tests__/error-handler-quota').get(async ctx => {
  await ctx.getCurrentUser()
  throw Object.assign(
    createCodedError(
      429,
      'Contribution limit exceeded. Please try again later.',
      CONTRIBUTION_QUOTA_EXCEEDED,
    ),
    { retryAfterSeconds: 420 },
  )
})

app.route('/api/v1/__tests__/error-handler-cooldown').get(async ctx => {
  await ctx.getCurrentUser()
  throw Object.assign(
    createCodedError(429, 'Please wait before posting again.', POSTING_COOLDOWN),
    {
      retryAfterSeconds: 420,
    },
  )
})

describe('app error handler', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('returns the cooldown code and retry time in the body and header', async () => {
    const request = createRequest()
    await request.authenticateAs(await createTestUser())
    const res = await request.get('/api/v1/__tests__/error-handler-cooldown').expect(429)
    expect(res.headers['retry-after']).toBe('420')
    expect(res.body).toMatchObject({ code: POSTING_COOLDOWN, retry_after_seconds: 420 })
    expect(res.body).not.toHaveProperty('can_upgrade')
  })

  it('sanitizes 5xx bodies in production', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('ENVIRONMENT', 'production')
    const request = createRequest()
    const res = await request.get('/api/v1/__tests__/error-handler-boom').expect(500)
    expect(res.body).toEqual({ message: 'Internal Server Error', code: 'INTERNAL_ERROR' })
    expect(res.body.stack).toBeUndefined()
  })

  it('sanitizes internal error details on staging independent of NODE_ENV', async () => {
    vi.stubEnv('ENVIRONMENT', 'staging')
    vi.stubEnv('NODE_ENV', 'test')
    const response = await createRequest().get('/api/v1/__tests__/error-handler-boom').expect(500)
    expect(response.body).toEqual({ message: 'Internal Server Error', code: 'INTERNAL_ERROR' })
    expect(response.body.stack).toBeUndefined()
  })

  it('includes details for 5xx bodies outside production', async () => {
    vi.stubEnv('NODE_ENV', 'test')
    vi.stubEnv('ENVIRONMENT', 'development')
    const request = createRequest()
    const res = await request.get('/api/v1/__tests__/error-handler-boom').expect(500)
    expect(res.body.message).toBe('sensitive internal detail')
    expect(res.body.code).toBe('INTERNAL_ERROR')
    expect(res.body.stack).toContain('sensitive internal detail')
  })

  it('sanitizes 5xx bodies for status-less errors in production', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('ENVIRONMENT', 'production')
    const request = createRequest()
    const res = await request.get('/api/v1/__tests__/error-handler-statusless').expect(500)
    expect(res.body).toEqual({ message: 'Internal Server Error', code: 'INTERNAL_ERROR' })
    expect(res.body.stack).toBeUndefined()
  })

  it('returns 500 for non-Error thrown strings in production without throwing', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('ENVIRONMENT', 'production')
    const request = createRequest()
    const res = await request.get('/api/v1/__tests__/error-handler-string').expect(500)
    expect(res.body).toEqual({ message: 'Internal Server Error', code: 'INTERNAL_ERROR' })
    expect(res.body.stack).toBeUndefined()
  })

  it('returns 500 for null throws in production without throwing', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('ENVIRONMENT', 'production')
    const request = createRequest()
    const res = await request.get('/api/v1/__tests__/error-handler-null').expect(500)
    expect(res.body).toEqual({ message: 'Internal Server Error', code: 'INTERNAL_ERROR' })
    expect(res.body.stack).toBeUndefined()
  })

  it('sets Retry-After, retry_after_seconds, and can_upgrade on CONTRIBUTION_QUOTA_EXCEEDED', async () => {
    const user = await createTestUser()
    const request = createRequest()
    await request.authenticateAs(user)
    const res = await request.get('/api/v1/__tests__/error-handler-quota').expect(429)
    expect(res.headers['retry-after']).toBe('420')
    expect(res.body).toMatchObject({
      code: CONTRIBUTION_QUOTA_EXCEEDED,
      retry_after_seconds: 420,
      can_upgrade: true,
    })
  })
})
