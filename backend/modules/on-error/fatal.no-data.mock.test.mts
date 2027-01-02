import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { projectConsoleError } from './console-format.mts'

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

// The one deployed record: the redacted error, and nothing else beside the header.
function expectRedactedRecord(
  spy: { mock: { calls: unknown[][] } },
  message: string,
  event: string,
  err: Error,
) {
  expect(spy.mock.calls).toHaveLength(1)
  expect(spy.mock.calls[0]).toHaveLength(1)
  expect(JSON.parse(spy.mock.calls[0]![0] as string)).toEqual({
    timestamp: expect.any(String),
    level: 'error',
    message,
    event,
    err: JSON.parse(JSON.stringify(projectConsoleError(err))),
  })
}

describe('onFatalError console reporting', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    vi.stubEnv('ENVIRONMENT', 'production')
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('CI', '')
    vi.stubEnv('SENTRY_DSN', '')
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    vi.resetModules()
  })

  it('logs fatal errors once even when ordinary reporting suppresses them', async () => {
    const { onFatalError } = await import('./index.mts')
    const consoleSpy = vi.spyOn(console, 'error').mockReturnValue(undefined)
    const err = Object.assign(new Error('private-ignored-fatal'), { code: 'EPIPE' })

    onFatalError(err)

    expectRedactedRecord(consoleSpy, 'Fatal error', 'fatal_error', err)
    expect(JSON.stringify(consoleSpy.mock.calls)).not.toContain('private-ignored-fatal')
    expect(captureException).not.toHaveBeenCalled()
  })

  it('logs and captures a fatal error without duplicate console output', async () => {
    const { onFatalError } = await import('./index.mts')
    const consoleSpy = vi.spyOn(console, 'error').mockReturnValue(undefined)
    const err = new TypeError('private-captured-fatal')

    onFatalError(err)

    expectRedactedRecord(consoleSpy, 'Fatal error', 'fatal_error', err)
    expect(JSON.stringify(consoleSpy.mock.calls)).not.toContain('private-captured-fatal')
    expect(captureException).toHaveBeenCalledExactlyOnceWith(err, {})
    expect(captureException.mock.calls[0]![0]).toBe(err)
  })

  it.each([
    ['development', ''],
    ['production', 'true'],
  ])('logs the full fatal error exactly once in %s with CI=%s', async (environment, ci) => {
    vi.stubEnv('NODE_ENV', environment)
    vi.stubEnv('CI', ci)
    const { onFatalError } = await import('./index.mts')
    const consoleSpy = vi.spyOn(console, 'error').mockReturnValue(undefined)
    const err = new TypeError('fatal diagnostic message for development or CI')

    onFatalError(err)

    expect(consoleSpy).toHaveBeenCalledExactlyOnceWith('Fatal error', err, { event: 'fatal_error' })
    expect(consoleSpy.mock.calls[0]![1]).toBe(err)
    expect(captureException).toHaveBeenCalledExactlyOnceWith(err, {})
  })

  it('writes one redacted record and captures once with Sentry enabled', async () => {
    vi.stubEnv('SENTRY_DSN', 'https://public@example.test/123')
    const { default: onError, recordModelProviderAlarm } = await import('./index.mts')
    const log = vi.spyOn(console, 'error').mockReturnValue(undefined)
    const warn = vi.spyOn(console, 'warn').mockReturnValue(undefined)
    const err = new Error('private')
    onError(err)
    expect(sentryMocks.init).toHaveBeenCalledOnce()
    expectRedactedRecord(log, 'Error reported', 'error_reported', err)
    expect(captureException).toHaveBeenCalledExactlyOnceWith(err, {})
    const alarm = {
      kind: 'provider-rejected' as const,
      provider: 'anthropic' as const,
      service: 'eval',
    }
    recordModelProviderAlarm(alarm)
    recordModelProviderAlarm(alarm)
    expect(warn).toHaveBeenCalledOnce()
    expect(sentryMocks.captureMessage).toHaveBeenCalledOnce()
  })

  it.each([false, true])(
    'logs a fatal error once outside CI with Sentry enabled=%s',
    async enabled => {
      vi.stubEnv('CI', '')
      vi.stubEnv('SENTRY_DSN', enabled ? 'https://public@example.test/123' : '')
      const { onFatalError } = await import('./index.mts')
      const consoleSpy = vi.spyOn(console, 'error').mockReturnValue(undefined)
      const err = new TypeError('private-deployed-fatal')
      expect(sentryMocks.init).toHaveBeenCalledTimes(enabled ? 1 : 0)

      onFatalError(err)

      expectRedactedRecord(consoleSpy, 'Fatal error', 'fatal_error', err)
      expect(JSON.stringify(consoleSpy.mock.calls)).not.toContain('private-deployed-fatal')
      expect(captureException).toHaveBeenCalledExactlyOnceWith(err, {})
      expect(captureException.mock.calls[0]![0]).toBe(err)
    },
  )
})
