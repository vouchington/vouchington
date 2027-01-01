import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import type http from 'node:http'
import { exitAfterErrorReporting, startApiServer } from './startup.mts'
import { derivePublicJwk, encodeJwkSet as encodeJwkSetForEnv } from '@vouchington/session-jwt'
import testPrivateKey from '@ts-shared/session-jwt/test-jwt-private-key'

type StartupDeps = Parameters<typeof startApiServer>[2]

function makeStartupDeps(overrides: Partial<StartupDeps> = {}): StartupDeps {
  return {
    waitForVisibilityConfig: vi.fn<() => Promise<void>>(() => Promise.resolve()),
    warmDatabaseConnections: vi.fn<() => Promise<void>>(() => Promise.resolve()),
    openLocalizationCatalog: vi.fn<() => void>(),
    exitWithFailure: vi.fn<() => void>(),
    flushErrorReporting: vi.fn<() => Promise<void>>(() => Promise.resolve()),
    logListening: vi.fn<(port: number) => void>(),
    reportFatalError: vi.fn<(error: Error) => void>(),
    ...overrides,
  }
}

function configureDeployedEnvironment(environment: string): void {
  vi.stubEnv('NODE_ENV', environment)
  vi.stubEnv('ENVIRONMENT', environment)
  vi.stubEnv('PLAYWRIGHT_TEST', 'false')
  vi.stubEnv('IMAGE_ORIGIN', 'https://images.example.org')
  vi.stubEnv('CF_WORKER_SECRET', 'x'.repeat(32))
  vi.stubEnv('CLOUDFLARE_TURNSTILE_SECRET_KEY', 'synthetic')
  vi.stubEnv('VERTEX_LOCATION', 'us')
  for (const name of [
    'VERTEX_PROJECT_ID',
    'VERTEX_PROJECT_NUMBER',
    'VERTEX_BATCH_BUCKET',
    'VERTEX_WIF_POOL_ID',
    'VERTEX_WIF_PROVIDER_ID',
    'VERTEX_SERVICE_ACCOUNT_EMAIL',
  ])
    vi.stubEnv(name, 'synthetic')
  vi.stubEnv('VOUCHA_SESSION_JWT_PRIVATE_KEYS_B64', encodeJwkSetForEnv([testPrivateKey]))
  vi.stubEnv(
    'VOUCHA_SESSION_JWT_PUBLIC_KEYS_B64',
    encodeJwkSetForEnv([derivePublicJwk(testPrivateKey)]),
  )
}

function makeServer() {
  let startupErrorHandler: ((error: Error) => void) | undefined
  let listeningHandler: (() => void) | undefined
  const server = {
    once: vi.fn<(event: string, handler: (error: Error) => void) => void>((event, handler) => {
      expect(event).toBe('error')
      startupErrorHandler = handler
    }),
    listen: vi.fn<(port: number, host: string, handler: () => void) => void>(
      (port, host, handler) => {
        expect(port).toBe(4321)
        expect(host).toBe('::')
        listeningHandler = handler
      },
    ),
    off: vi.fn<() => void>(),
  }
  return {
    server: server as unknown as http.Server,
    emitStartupError: (error: Error) => startupErrorHandler?.(error),
    emitListening: () => listeningHandler?.(),
  }
}

describe('startApiServer', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('does not listen when Hacker News visibility configuration fails to initialize', async () => {
    const { server } = makeServer()
    const error = new Error('visibility config unavailable')
    const deps = makeStartupDeps({ waitForVisibilityConfig: () => Promise.reject(error) })
    await startApiServer(server, 4321, deps)
    expect(deps.reportFatalError).toHaveBeenCalledWith(error)
    expect(server.listen).not.toHaveBeenCalled()
  })

  it.each([
    ['staging', 'NODE_ENV', undefined],
    ['staging', 'CF_WORKER_SECRET', ' '.repeat(32)],
    ['production', 'CLOUDFLARE_TURNSTILE_SECRET_KEY', undefined],
    ['production', 'ENVIRONMENT', '  '],
  ] as const)(
    'rejects %s with missing or blank %s before binding',
    async (environment, name, value) => {
      configureDeployedEnvironment(environment)
      vi.stubEnv(name, value)
      const { server } = makeServer()
      const deps = makeStartupDeps()
      await startApiServer(server, 4321, deps)
      expect(deps.reportFatalError).toHaveBeenCalledWith(new Error(`${name} must be configured`))
      expect(server.listen).not.toHaveBeenCalled()
    },
  )

  it('recognizes an ECS task even when both deployment markers are absent', async () => {
    vi.stubEnv('ECS_CONTAINER_METADATA_URI_V4', 'http://metadata.invalid')
    vi.stubEnv('NODE_ENV', undefined)
    vi.stubEnv('ENVIRONMENT', undefined)
    const { server } = makeServer()
    const deps = makeStartupDeps()
    await startApiServer(server, 4321, deps)
    expect(deps.reportFatalError).toHaveBeenCalledWith(new Error('ENVIRONMENT must be configured'))
    expect(server.listen).not.toHaveBeenCalled()
  })

  it('accepts staging without optional or worker inputs', async () => {
    configureDeployedEnvironment('staging')
    vi.stubEnv('VOUCHA_SESSION_JWT_PUBLIC_KEYS_B64', undefined)
    vi.stubEnv('IDENTITY_FINGERPRINT_SECRET', undefined)
    vi.stubEnv('DSA_TRANSPARENCY_DATABASE_TOKEN', undefined)
    const { server } = makeServer()
    await startApiServer(server, 4321, makeStartupDeps())
    expect(server.listen).toHaveBeenCalledOnce()
  })

  it.each(['staging', 'production'])(
    'rejects missing %s keys before binding',
    async environment => {
      configureDeployedEnvironment(environment)
      vi.stubEnv('VOUCHA_SESSION_JWT_PRIVATE_KEYS_B64', '')
      vi.stubEnv('VOUCHA_SESSION_JWT_PUBLIC_KEYS_B64', '')
      const { server } = makeServer()
      const deps = makeStartupDeps()

      await startApiServer(server, 4321, deps)

      expect(deps.reportFatalError).toHaveBeenCalledWith(
        expect.objectContaining({ message: expect.stringContaining('must be configured') }),
      )
      expect(deps.reportFatalError).toHaveBeenCalledOnce()
      expect(server.listen).not.toHaveBeenCalled()
      await Promise.resolve()
      expect(deps.exitWithFailure).toHaveBeenCalledOnce()
    },
  )

  it.each(['staging', 'production'])(
    'rejects missing %s Vertex configuration before binding',
    async environment => {
      configureDeployedEnvironment(environment)
      vi.stubEnv('VERTEX_WIF_POOL_ID', '')
      const { server } = makeServer()
      const deps = makeStartupDeps()

      await startApiServer(server, 4321, deps)

      expect(deps.reportFatalError).toHaveBeenCalledWith(
        expect.objectContaining({ message: expect.stringContaining('VERTEX_WIF_POOL_ID') }),
      )
      expect(server.listen).not.toHaveBeenCalled()
    },
  )

  it.each(['staging', 'production'])(
    'rejects the %s Playwright bypass before binding',
    async environment => {
      configureDeployedEnvironment(environment)
      vi.stubEnv('PLAYWRIGHT_TEST', 'true')
      const { server } = makeServer()
      const deps = makeStartupDeps()

      await startApiServer(server, 4321, deps)

      expect(deps.reportFatalError).toHaveBeenCalledWith(
        expect.objectContaining({ message: expect.stringContaining('PLAYWRIGHT_TEST') }),
      )
      expect(server.listen).not.toHaveBeenCalled()
      await Promise.resolve()
      expect(deps.exitWithFailure).toHaveBeenCalledOnce()
    },
  )

  it('warms connections before listening when deployed, and listens if that fails', async () => {
    configureDeployedEnvironment('staging')
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {})
    onTestFinished(() => errorLog.mockRestore())
    const { server } = makeServer()
    const warmUp = Promise.withResolvers<void>()
    const started = Promise.withResolvers<void>()
    const deps = makeStartupDeps({
      warmDatabaseConnections: () => {
        started.resolve()
        return warmUp.promise
      },
    })

    const startup = startApiServer(server, 4321, deps)
    await Promise.race([started.promise, startup])
    expect(server.listen).not.toHaveBeenCalled()
    warmUp.reject(new Error('database unavailable'))
    await startup

    expect(server.listen).toHaveBeenCalledOnce()
    expect(deps.reportFatalError).not.toHaveBeenCalled()
  })

  it('opens the localization catalog before listening when deployed', async () => {
    configureDeployedEnvironment('staging')
    const { server } = makeServer()
    const openLocalizationCatalog = vi.fn<() => void>(() => {
      expect(server.listen).not.toHaveBeenCalled()
    })

    await startApiServer(server, 4321, makeStartupDeps({ openLocalizationCatalog }))

    expect(openLocalizationCatalog).toHaveBeenCalledOnce()
    expect(server.listen).toHaveBeenCalledOnce()
  })

  it('still warms connections and listens when the localization catalog fails to open', async () => {
    configureDeployedEnvironment('staging')
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {})
    onTestFinished(() => errorLog.mockRestore())
    const { server } = makeServer()
    const deps = makeStartupDeps({
      openLocalizationCatalog: () => {
        throw new Error('unable to open database file')
      },
    })

    await startApiServer(server, 4321, deps)

    expect(deps.warmDatabaseConnections).toHaveBeenCalledOnce()
    expect(server.listen).toHaveBeenCalledOnce()
    expect(deps.reportFatalError).not.toHaveBeenCalled()
  })

  it('does not warm up outside a deployed environment', async () => {
    vi.stubEnv('ENVIRONMENT', 'development')
    const { server } = makeServer()
    const deps = makeStartupDeps()

    await startApiServer(server, 4321, deps)

    expect(server.listen).toHaveBeenCalledOnce()
    expect(deps.warmDatabaseConnections).not.toHaveBeenCalled()
    expect(deps.openLocalizationCatalog).not.toHaveBeenCalled()
  })

  it.each(['resolve', 'reject'] as const)(
    'exits one microtask after error reporting %ss',
    async outcome => {
      const flush = Promise.withResolvers<void>()
      const exitWithFailure = vi.fn<() => void>()

      exitAfterErrorReporting(() => flush.promise, exitWithFailure)
      expect(exitWithFailure).not.toHaveBeenCalled()

      if (outcome === 'resolve') flush.resolve()
      else flush.reject(new Error('flush failed'))
      await Promise.resolve()

      expect(exitWithFailure).toHaveBeenCalledOnce()
    },
  )

  it('logs and reports startup errors before flushing and exiting', async () => {
    const { server, emitStartupError } = makeServer()
    const flush = Promise.withResolvers<void>()
    const exited = Promise.withResolvers<void>()
    const exitWithFailure = vi.fn<() => void>(() => exited.resolve())
    const flushErrorReporting = vi.fn<() => Promise<void>>(() => flush.promise)
    const reportFatalError = vi.fn<(error: Error) => void>()
    const error = Object.assign(new Error('listen EADDRINUSE'), { code: 'EADDRINUSE' })
    const deps = makeStartupDeps({
      exitWithFailure,
      flushErrorReporting,
      reportFatalError,
    })

    await startApiServer(server, 4321, deps)
    emitStartupError(error)

    expect(reportFatalError).toHaveBeenCalledWith(error)
    expect(flushErrorReporting).toHaveBeenCalledOnce()
    expect(exitWithFailure).not.toHaveBeenCalled()

    flush.resolve()
    await exited.promise
    expect(exitWithFailure).toHaveBeenCalledOnce()
  })

  it('removes the startup error listener after the IPv6-safe bind succeeds', async () => {
    const { server, emitListening } = makeServer()
    const logListening = vi.fn<(port: number) => void>()

    await startApiServer(server, 4321, makeStartupDeps({ logListening }))
    emitListening()

    expect(server.off).toHaveBeenCalledWith('error', expect.any(Function))
    expect(logListening).toHaveBeenCalledWith(4321)
  })
})
