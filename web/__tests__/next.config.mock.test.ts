import { randomBytes } from 'node:crypto'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'

const {
  constrainedMemoryBytes,
  cpuCount,
  physicalMemoryBytes,
  sentryConfigCall,
  withSentryConfig,
} = vi.hoisted(() => {
  const memoryLimit = 13_189_304_320
  const capturedConfig: { nextConfig?: unknown; sentryBuildOptions?: unknown } = {}
  const constrainedProcess = Object.create(process) as NodeJS.Process
  Object.defineProperty(constrainedProcess, 'constrainedMemory', {
    value: () => memoryLimit,
  })
  vi.stubGlobal('process', constrainedProcess)

  return {
    constrainedMemoryBytes: memoryLimit,
    cpuCount: 24,
    physicalMemoryBytes: 64 * 1024 ** 3,
    sentryConfigCall: capturedConfig,
    withSentryConfig: vi.fn<(nextConfig: unknown, sentryBuildOptions?: unknown) => unknown>(
      (nextConfig, sentryBuildOptions) => {
        capturedConfig.nextConfig = nextConfig
        capturedConfig.sentryBuildOptions = sentryBuildOptions
        return nextConfig
      },
    ),
  }
})
vi.mock(import('node:os'), () => {
  // Bun applies the mock to packages too, and Next reads the rest of `node:os`.
  const mockedOs = {
    ...process.getBuiltinModule('node:os'),
    totalmem: () => physicalMemoryBytes,
    cpus: () => Array.from({ length: cpuCount }, () => ({})),
  }
  return {
    ...mockedOs,
    default: mockedOs,
  } as unknown as typeof import('node:os')
})
vi.mock(
  import('@sentry/nextjs/config'),
  () =>
    ({
      withSentryConfig,
    }) as unknown as typeof import('@sentry/nextjs/config'),
)

import loadConfig from '../next.config'
import { nextBuildPageDataWorkerCount } from '../next-build-page-data-worker-count'
import { PHASE_PRODUCTION_SERVER } from 'next/constants'
import { unstable_getResponseFromNextConfig } from 'next/experimental/testing/server'

const config = loadConfig(PHASE_PRODUCTION_SERVER)

describe('next.config', () => {
  afterEach(() => vi.doUnmock(import('sharp')))

  afterAll(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it.each(['0.34.5', 'invalid'])(
    'rejects unsafe Sharp %s while loading the config',
    async version => {
      vi.resetModules()
      vi.doMock(
        import('sharp'),
        () =>
          ({
            default: { versions: { sharp: version } },
          }) as unknown as typeof import('sharp'),
      )
      await expect(
        vi.importActual<typeof import('../next.config')>('../next.config'),
      ).rejects.toThrow('requires sharp >=0.35.0')
    },
  )

  it.each(['0.35.0', '1.0.0'])('loads the config with secure Sharp %s', async version => {
    vi.resetModules()
    vi.doMock(
      import('sharp'),
      () =>
        ({
          default: { versions: { sharp: version } },
        }) as unknown as typeof import('sharp'),
    )
    await withSentryConfig.withImplementation(
      nextConfig => nextConfig,
      async () => {
        const loaded = await vi.importActual<typeof import('../next.config')>('../next.config')
        expect(loaded.default(PHASE_PRODUCTION_SERVER)).toMatchObject({
          experimental: { authInterrupts: true },
        })
      },
    )
  })

  it('does not set webpack config (Turbopack is the bundler)', () => {
    expect(config.webpack).toBeUndefined()
  })

  it('optimizes icon package imports', () => {
    expect(config.experimental?.optimizePackageImports).toEqual(
      expect.arrayContaining(['lucide-react', 'recharts']),
    )
  })

  it('keeps Next.js default TypeScript CLI mode enabled for TypeScript 7', () => {
    expect(config.experimental?.useTypeScriptCli).toBeUndefined()
  })

  it('caps page-data workers from the stricter host or cgroup memory limit', () => {
    const expectedWorkers = nextBuildPageDataWorkerCount({
      physicalMemoryBytes,
      constrainedMemoryBytes,
      cpuCount,
    })

    expect(expectedWorkers).toBe(1)
    expect(config.experimental?.cpus).toBe(expectedWorkers)
  })

  it('sets CORS headers for all Next static assets', async () => {
    const headersConfig = config.headers
    expect(typeof headersConfig).toBe('function')
    if (!headersConfig) throw new Error('next.config headers() is required for static asset CORS')

    const headers = await headersConfig()

    expect(headers).toEqual(
      expect.arrayContaining([
        {
          source: '/_next/static/:path*',
          headers: [{ key: 'Access-Control-Allow-Origin', value: '*' }],
        },
      ]),
    )
  })

  it.each([
    ['/data-points?sort=new', '/experiences?sort=new'],
    ['/data-points/create?topic=bank', '/experiences/create?topic=bank'],
    ['/data-point/example', '/experience/example'],
    ['/data-point/example/comment/123', '/experience/example/comment/123'],
    ['/bank-account/example/data-points?after=1', '/bank-account/example/experiences?after=1'],
  ])('permanently redirects %s to %s', async (source, destination) => {
    const origin = 'https://voucha.ai'
    const response = await unstable_getResponseFromNextConfig({
      url: origin + source,
      nextConfig: config,
    })

    expect(response.status).toBe(308)
    expect(response.headers.get('location')).toBe(origin + destination)
  })

  it('keeps client monitoring and gates source map uploads on the trusted build flag', () => {
    expect(sentryConfigCall.nextConfig).toBe(config)
    expect(sentryConfigCall.sentryBuildOptions).toMatchObject({
      org: 'vouchington',
      project: 'vouchington-web',
      sourcemaps: { upload: false, injectDebugIds: false },
    })
  })

  it('uploads source maps and injects debug IDs when the trusted build flag is set', async () => {
    vi.stubEnv('SENTRY_SOURCE_MAP_UPLOAD', '1')
    vi.stubEnv('SENTRY_RELEASE', randomBytes(20).toString('hex'))
    vi.resetModules()
    await vi.importActual<typeof import('../next.config')>('../next.config')
    expect(sentryConfigCall.sentryBuildOptions).toMatchObject({
      sourcemaps: { upload: true, injectDebugIds: true },
    })
  })
})
