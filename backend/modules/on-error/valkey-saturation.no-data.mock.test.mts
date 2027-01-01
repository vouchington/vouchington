import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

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

const { captureMessage, addBreadcrumb } = sentryMocks

const context = {
  client: 'glide-mq',
  command: 'HGETALL',
  attempt: 2,
}

describe('recordValkeySaturation console privacy', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    vi.stubEnv('NODE_ENV', 'staging')
    vi.stubEnv('ENVIRONMENT', 'staging')
    vi.stubEnv('SENTRY_DSN', undefined)
    vi.stubEnv('CI', undefined)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    vi.resetModules()
  })

  it('keeps deployed selected client and command identifiers and original Sentry context', async () => {
    const { recordValkeySaturation } = await import('./valkey-saturation.mts')
    const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    recordValkeySaturation(context)

    expect(consoleWarn).toHaveBeenCalledOnce()
    expect(JSON.parse(consoleWarn.mock.calls[0]![0] as string)).toEqual({
      timestamp: expect.any(String),
      level: 'warn',
      message: 'Valkey inflight saturation retry',
      event: 'valkey_inflight_saturation',
      client: 'glide-mq',
      command: 'HGETALL',
      attempt: 2,
    })
    expect(addBreadcrumb).toHaveBeenCalledExactlyOnceWith({
      category: 'valkey',
      message: 'inflight saturation retry',
      level: 'warning',
      data: context,
    })
    expect(captureMessage).toHaveBeenCalledExactlyOnceWith('valkey_inflight_saturation', {
      level: 'warning',
      tags: {
        reason: 'valkey_inflight_saturation',
        client: context.client,
        command: context.command,
      },
      extra: { attempt: 2 },
    })
  })

  it('omits a selected identifier containing free-form provider text', async () => {
    const { recordValkeySaturation } = await import('./valkey-saturation.mts')
    const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    recordValkeySaturation({ client: 'Bearer private-client-secret', command: 'GET', attempt: 1 })

    expect(consoleWarn).toHaveBeenCalledOnce()
    expect(JSON.parse(consoleWarn.mock.calls[0]![0] as string)).toEqual({
      timestamp: expect.any(String),
      level: 'warn',
      message: 'Valkey inflight saturation retry',
      event: 'valkey_inflight_saturation',
      command: 'GET',
      attempt: 1,
    })
    expect(JSON.stringify(consoleWarn.mock.calls)).not.toContain('private-client-secret')
  })

  it.each([
    ['development', ''],
    ['production', 'true'],
  ])('retains full ordinary console context in %s with CI=%s', async (environment, ci) => {
    vi.stubEnv('NODE_ENV', environment)
    vi.stubEnv('CI', ci)
    const { recordValkeySaturation } = await import('./valkey-saturation.mts')
    const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    recordValkeySaturation(context)

    expect(consoleWarn).toHaveBeenCalledExactlyOnceWith('Valkey inflight saturation retry', {
      event: 'valkey_inflight_saturation',
      ...context,
    })
  })
})
