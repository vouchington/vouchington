import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { stringFromUnknown } from '@ts-shared/utils/string-from-unknown'

// Mirrors vitest.setup.sentry-mock.mts; kept local so this .mock test owns its vi.mock().
const sentryMocks = vi.hoisted(() => {
  const key = 'vouchaSentryMocks'
  const globalMocks = globalThis as typeof globalThis & {
    [key]?: {
      init: ReturnType<typeof vi.fn<VitestLooseMock>>
      captureException: ReturnType<typeof vi.fn<VitestLooseMock>>
      captureMessage: ReturnType<typeof vi.fn<VitestLooseMock>>
      flush: ReturnType<typeof vi.fn<VitestLooseMock>>
      addBreadcrumb: ReturnType<typeof vi.fn<VitestLooseMock>>
    }
  }
  const mocks = globalMocks[key] ?? {
    init: vi.fn<VitestLooseMock>(),
    captureException: vi.fn<VitestLooseMock>(),
    captureMessage: vi.fn<VitestLooseMock>(),
    flush: vi.fn<VitestLooseMock>(() => Promise.resolve(true)),
    addBreadcrumb: vi.fn<VitestLooseMock>(),
  }
  globalMocks[key] = mocks
  return mocks
})

vi.mock<typeof import('@sentry/node')>(import('@sentry/node'), () => ({
  ...sentryMocks,
  default: sentryMocks,
}))

const captureException = sentryMocks.captureException
const flush = sentryMocks.flush

import onError, { flushSentry } from './index.mts'
import { CrawlerNetworkError, CrawlerTimeoutError } from './errors.mts'
import {
  runWithCredentialRequestContext,
  runWithSessionRequestContext,
} from '@modules/request-client-info'

function makeErrorWithFields(fields: Record<string, unknown>): Error & Record<string, unknown> {
  const error = new Error(stringFromUnknown(fields.message ?? 'error')) as Error &
    Record<string, unknown>
  for (const [key, value] of Object.entries(fields)) error[key] = value
  return error
}

describe('onError console logging', () => {
  let consoleSpy: ReturnType<typeof vi.spyOn>
  let originalEnv: string | undefined
  let originalCI: string | undefined

  beforeEach(() => {
    originalEnv = process.env.NODE_ENV
    originalCI = process.env.CI
    consoleSpy = vi.spyOn(console, 'error').mockReturnValue(undefined)
    vi.clearAllMocks()
  })

  afterEach(() => {
    process.env.NODE_ENV = originalEnv
    if (originalCI === undefined) {
      delete process.env.CI
    } else {
      process.env.CI = originalCI
    }
    vi.restoreAllMocks()
    captureException.mockReset()
    flush.mockReset()
    flush.mockResolvedValue(true)
  })
  it.each([
    ['development', undefined],
    ['production', 'true'],
  ])('logs the full error to console in %s with CI=%s', (environment, ci) => {
    process.env.NODE_ENV = environment
    if (ci) process.env.CI = ci
    else delete process.env.CI
    const err = new Error('something went wrong')
    onError(err)
    expect(consoleSpy).toHaveBeenCalledWith('Error reported', err, { event: 'error_reported' })
  })
  it('omits IP and device identifiers from structured console logs', () => {
    process.env.NODE_ENV = 'development'
    delete process.env.CI
    const err = new Error('request failed')

    runWithSessionRequestContext(
      {
        client: 'swift',
        platform: 'ios',
        appVersion: '1.2.3',
        sdkVersion: '2.0.0',
        deviceId: 'device-1',
        ipAddress: '203.0.113.1',
        requestId: 'request-1',
      },
      () => onError(err),
    )

    expect(consoleSpy).toHaveBeenCalledWith('Error reported', err, {
      event: 'error_reported',
      request_interface: 'rest',
      request_credential: 'session',
      client: 'swift',
      client_platform: 'ios',
      client_app_version: '1.2.3',
      client_sdk_version: '2.0.0',
      request_id: 'request-1',
    })
  })
  it('does not log to console in test mode', () => {
    process.env.NODE_ENV = 'test'
    delete process.env.CI
    const err = new Error('test error')
    onError(err)
    expect(consoleSpy).not.toHaveBeenCalled()
  })
  it('does not log to console in test mode even when CI=true', () => {
    process.env.NODE_ENV = 'test'
    process.env.CI = 'true'
    const err = new Error('ci test error')
    onError(err)
    expect(consoleSpy).not.toHaveBeenCalled()
  })
  it('logs in production without CI when Sentry was disabled at initialization', () => {
    process.env.NODE_ENV = 'production'
    delete process.env.CI
    const err = new Error('prod error')
    onError(err)
    expect(consoleSpy).toHaveBeenCalledOnce()
    expect(JSON.parse(consoleSpy.mock.calls[0]![0] as string)).toMatchObject({
      event: 'error_reported',
      err: { name: err.name },
    })
  })
  it('drops deployed console private fields while retaining the original Sentry error', () => {
    process.env.NODE_ENV = 'production'
    delete process.env.CI
    const err = Object.assign(
      new TypeError('https://user:private-password@example.test/path?code=private-code'),
      {
        cause: new Error('private-cause'),
        request: { authorization: 'private-header' },
      },
    )
    onError(err)
    const output = JSON.stringify(consoleSpy.mock.calls)
    for (const secret of ['private-password', 'private-code', 'private-cause', 'private-header']) {
      expect(output).not.toContain(secret)
    }
    expect(captureException).toHaveBeenCalledWith(err, {})
  })
  it('does not log 4xx errors', () => {
    process.env.NODE_ENV = 'development'
    delete process.env.CI
    const err = makeErrorWithFields({ message: 'not found', status: 404 })
    onError(err)
    expect(consoleSpy).not.toHaveBeenCalled()
  })
  it('does not log 4xx statusCode errors', () => {
    process.env.NODE_ENV = 'development'
    delete process.env.CI
    const err = makeErrorWithFields({ message: 'bad request', statusCode: 400 })
    onError(err)
    expect(consoleSpy).not.toHaveBeenCalled()
  })
  it('does not log ECONNRESET', () => {
    process.env.NODE_ENV = 'development'
    delete process.env.CI
    const err = makeErrorWithFields({ message: 'connection reset', code: 'ECONNRESET' })
    onError(err)
    expect(consoleSpy).not.toHaveBeenCalled()
  })

  it('does not log EPIPE', () => {
    process.env.NODE_ENV = 'development'
    delete process.env.CI
    const err = makeErrorWithFields({ message: 'broken pipe', code: 'EPIPE' })
    onError(err)
    expect(consoleSpy).not.toHaveBeenCalled()
  })

  it('does not log ignored placeholder messages', () => {
    process.env.NODE_ENV = 'development'
    delete process.env.CI
    onError(new Error('placeholder error ignore message'))
    expect(consoleSpy).not.toHaveBeenCalled()
  })

  it('throws when called with a non-error value', () => {
    expect(() => onError('boom' as unknown as Error)).toThrow(
      'onError expects an Error instance, received: string with value: boom',
    )
  })

  it('does not log errors with suppressLogging tag', () => {
    process.env.NODE_ENV = 'development'
    delete process.env.CI
    const err = makeErrorWithFields({
      message: 'suppressed',
      tags: { suppressLogging: true },
    })
    onError(err)
    expect(consoleSpy).not.toHaveBeenCalled()
    expect(captureException).not.toHaveBeenCalled()
  })

  it('captures 5xx errors with Sentry tags and extra data', () => {
    process.env.NODE_ENV = 'production'
    delete process.env.CI
    const err = makeErrorWithFields({
      message: 'server error',
      statusCode: 503,
      tags: { component: 'test' },
      extra: { requestId: 'req-1' },
    })

    onError(err)

    expect(captureException).toHaveBeenCalledWith(err, {
      tags: { component: 'test' },
      extra: { requestId: 'req-1' },
    })
  })

  it('enriches captured errors from request client context', () => {
    const err = new Error('request failed')
    runWithSessionRequestContext(
      {
        client: 'swift',
        platform: 'ios',
        appVersion: '1.2.3',
        sdkVersion: '2.0.0',
        deviceId: 'device-1',
        ipAddress: '203.0.113.1',
        requestId: 'request-1',
      },
      () => onError(err),
    )
    expect(captureException).toHaveBeenCalledWith(err, {
      tags: {
        request_interface: 'rest',
        request_credential: 'session',
        client: 'swift',
        client_platform: 'ios',
        client_app_version: '1.2.3',
        client_sdk_version: '2.0.0',
        request_id: 'request-1',
      },
      extra: { client_device_id: 'device-1', client_ip_address: '203.0.113.1' },
    })
  })

  it('tags captured errors with a credentialed request origin', () => {
    const err = new Error('tool failed')
    runWithCredentialRequestContext(
      { interface: 'mcp', credential: 'oauth', client: null, oauthClientId: 'client-1' },
      () => onError(err),
    )
    expect(captureException).toHaveBeenCalledWith(err, {
      tags: { request_interface: 'mcp', request_credential: 'oauth', oauth_client_id: 'client-1' },
    })
  })

  it('flushes Sentry with the configured timeout', async () => {
    flush.mockResolvedValue(true)

    await flushSentry(1234)

    expect(flush).toHaveBeenCalledWith(1234)
  })

  it('flushes Sentry with the default timeout', async () => {
    flush.mockResolvedValue(true)

    await flushSentry()

    expect(flush).toHaveBeenCalledWith(2000)
  })

  it('does not log or capture expected crawler timeout errors', () => {
    process.env.NODE_ENV = 'development'
    delete process.env.CI
    const err = new CrawlerTimeoutError('https://example.com', 10_000, 10_000)
    onError(err)
    expect(consoleSpy).not.toHaveBeenCalled()
    expect(captureException).not.toHaveBeenCalled()
  })

  it('does not log or capture expected crawler DNS errors', () => {
    process.env.NODE_ENV = 'development'
    delete process.env.CI
    const err = new CrawlerNetworkError('https://example.com', 100, new Error('ENOTFOUND'))
    onError(err)
    expect(consoleSpy).not.toHaveBeenCalled()
    expect(captureException).not.toHaveBeenCalled()
  })
})
