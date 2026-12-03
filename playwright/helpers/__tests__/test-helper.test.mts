import { describe, expect, it, vi } from 'vitest'
import type { BrowserContext, Route, TestInfo } from '@playwright/test'
import { playwrightTimeoutFixture } from '../../config/test-timeout.mts'
import { browserErrorsFixture, clientIpFixture } from '../test.mts'

// One millisecond over the 30 s product cap.
const TIMEOUT_ABOVE_CAP_MS = 30_001

type Listener = (...args: unknown[]) => void

class MockBrowserContext {
  readonly listeners = new Map<string, Set<Listener>>()

  emit(event: string, ...args: unknown[]) {
    for (const listener of this.listeners.get(event) ?? []) {
      listener(...args)
    }
  }

  off(event: string, listener: Listener) {
    this.listeners.get(event)?.delete(listener)
    return this
  }

  on(event: string, listener: Listener) {
    const listeners = this.listeners.get(event) ?? new Set<Listener>()
    listeners.add(listener)
    this.listeners.set(event, listeners)
    return this
  }

  pages() {
    return []
  }

  route = vi.fn<(...args: Array<never>) => unknown>(
    (_pattern: RegExp, _handler: (route: Route) => unknown) => Promise.resolve(),
  )
}

function createTestInfo(
  overrides: Partial<{
    expectedStatus: TestInfo['expectedStatus']
    status: TestInfo['status']
  }> = {},
) {
  return {
    attach: vi.fn<(...args: Array<never>) => unknown>(() => Promise.resolve()),
    expectedStatus: overrides.expectedStatus ?? 'passed',
    status: overrides.status ?? 'passed',
    timeout: 30_000,
    setTimeout: vi.fn<(timeout: number) => void>(),
  } as unknown as TestInfo
}

describe('browserErrorsFixture', () => {
  it('installs the product network rules and fails on unhandled browser errors', async () => {
    const context = new MockBrowserContext()
    const testInfo = createTestInfo()

    await expect(
      browserErrorsFixture(
        { context: context as unknown as BrowserContext },
        () => {
          context.emit('weberror', {
            error: () => new Error('fixture page exploded'),
            page: () => ({ url: () => 'http://localhost:8787/fixture' }),
          })
          return Promise.resolve()
        },
        testInfo,
      ),
    ).rejects.toThrow(/Unhandled browser issue detected/)

    const routed = context.route.mock.calls.map(([pattern]) => String(pattern))
    expect(routed.some(pattern => pattern.includes('g\\.voucha\\.ai'))).toBe(true)
    expect(testInfo.attach).toHaveBeenCalledOnce()
  })

  it('rejects an effective test timeout above the product cap', async () => {
    const context = new MockBrowserContext()
    const testInfo = Object.assign(createTestInfo(), { timeout: TIMEOUT_ABOVE_CAP_MS })

    await expect(
      browserErrorsFixture(
        { context: context as unknown as BrowserContext },
        () => Promise.resolve(),
        testInfo,
      ),
    ).rejects.toThrow(/Playwright effective test timeout/)
  })
})

describe('guarded browser monitor', () => {
  it('keeps browser monitoring active after the independent timeout guard', async () => {
    const context = new MockBrowserContext()
    const info = createTestInfo()
    await expect(
      playwrightTimeoutFixture(
        {},
        async () => {
          await browserErrorsFixture(
            { context: context as unknown as BrowserContext },
            async () => {
              context.emit('weberror', {
                error: () => new Error('guarded browser failure'),
                page: () => null,
              })
            },
            info,
          )
        },
        info,
      ),
    ).rejects.toThrow(/Unhandled browser issue detected/)
    expect(info.attach).toHaveBeenCalledOnce()
    expect(context.listeners.get('weberror')?.size).toBe(0)
  })
})

describe('clientIpFixture', () => {
  type UrlMatcher = (url: URL) => boolean
  type RouteHandler = (route: Route) => Promise<void>

  async function installFixture() {
    const context = new MockBrowserContext()
    let clientIp = ''
    await clientIpFixture(
      { context: context as unknown as BrowserContext, baseURL: 'http://localhost:9453' },
      run => {
        clientIp = run
        return Promise.resolve()
      },
      { workerIndex: 1, retry: 0 } as unknown as TestInfo,
    )
    const [matcher, handler] = context.route.mock.calls[0] as unknown as [UrlMatcher, RouteHandler]
    return { clientIp, matcher, handler }
  }

  function fakeRoute(headers: Record<string, string>) {
    const fallback = vi.fn<(options: { headers: Record<string, string> }) => Promise<void>>(() =>
      Promise.resolve(),
    )
    const route = {
      request: () => ({ allHeaders: () => Promise.resolve(headers) }),
      fallback,
    } as unknown as Route
    return { route, fallback }
  }

  it('gives each test a distinct client IP and scopes it to auth API calls on the Worker origin', async () => {
    const first = await installFixture()
    const second = await installFixture()
    expect(first.clientIp).not.toBe(second.clientIp)
    expect(first.matcher(new URL('http://localhost:9453/api/v1/auth/email-address/login'))).toBe(
      true,
    )
    expect(first.matcher(new URL('http://localhost:9453/api/v1/posts'))).toBe(false)
    expect(first.matcher(new URL('https://example.com/api/v1/auth/email-address/login'))).toBe(
      false,
    )
  })

  it('adds the IP, falls back to later handlers, and keeps an IP the test set itself', async () => {
    const { clientIp, handler } = await installFixture()
    const added = fakeRoute({ accept: '*/*' })
    await handler(added.route)
    expect(added.fallback).toHaveBeenCalledWith({
      headers: { 'cf-connecting-ip': clientIp, accept: '*/*' },
    })

    const explicit = fakeRoute({ 'cf-connecting-ip': '2001:db8::1' })
    await handler(explicit.route)
    expect(explicit.fallback).toHaveBeenCalledWith({
      headers: { 'cf-connecting-ip': '2001:db8::1' },
    })
  })
})
