// @vitest-environment node

import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getContentLimits } from '@/lib/api/server/content-limits'
import { getCaptchaConfig } from '@/lib/api/server/captcha-config'
import { expireSharedReads } from '@/test-helpers/shared-reads'
import { encodeFeatureFlagCookie } from '../shared'
import { getEffectiveServerFeatureFlag, getGlobalServerFeatureFlags } from '../server'

const { mockCookies, mockHeaders, mockFetch } = vi.hoisted(() => ({
  mockCookies: vi.fn<VitestLooseMock>(),
  mockHeaders: vi.fn<VitestLooseMock>(),
  mockFetch: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('next/headers'), () => ({
  cookies: mockCookies,
  headers: mockHeaders,
}))

vi.stubGlobal('fetch', mockFetch)

/** The request one render runs in: its own session and, optionally, its own `ff` override. */
function renderAs(sessionToken: string, overrides?: Record<string, boolean>): void {
  const jar: Record<string, string> = {
    st: sessionToken,
    ...(overrides ? { ff: encodeFeatureFlagCookie(overrides) } : {}),
  }
  mockCookies.mockResolvedValue({
    get: (name: string) => (name in jar ? { value: jar[name] } : undefined),
  })
}

describe('config reads shared between viewers', () => {
  beforeEach(() => {
    expireSharedReads()
    mockFetch.mockReset()
    mockHeaders.mockResolvedValue(new Headers())
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  afterAll(() => {
    vi.unstubAllGlobals()
  })

  it('keeps one viewer flag overrides out of what the next viewer reads', async () => {
    mockFetch.mockImplementation(async () =>
      Response.json({ flags: { fediverse: false }, overrides: {} }),
    )

    renderAs('viewer-a', { fediverse: true })
    await expect(getEffectiveServerFeatureFlag('fediverse')).resolves.toBe(true)
    const viewerAGlobal = await getGlobalServerFeatureFlags()
    viewerAGlobal.fediverse = true

    renderAs('viewer-b')
    await expect(getEffectiveServerFeatureFlag('fediverse')).resolves.toBe(false)
    await expect(getGlobalServerFeatureFlags()).resolves.toEqual({ fediverse: false })

    expect(mockFetch).toHaveBeenCalledOnce()
    const [, init] = mockFetch.mock.calls[0] as [string, RequestInit]
    expect(init.headers).toMatchObject({ Cookie: '', 'x-voucha-request-kind': 'global-config' })
  })

  it('shares content limits across viewers without forwarding session cookies', async () => {
    const limits = { post_images_max: 7 }
    mockFetch.mockImplementation(async () => Response.json(limits))
    renderAs('viewer-a', { fediverse: true })
    const first = getContentLimits()
    renderAs('viewer-b')
    await expect(Promise.all([first, getContentLimits()])).resolves.toEqual([limits, limits])
    await expect(getContentLimits()).resolves.toEqual(limits)
    expect(mockFetch).toHaveBeenCalledOnce()
    const [, init] = mockFetch.mock.calls[0] as [string, RequestInit]
    expect(init.headers).toMatchObject({ Cookie: '', 'x-voucha-request-kind': 'global-config' })
  })

  it('answers a second viewer from the first captcha config read', async () => {
    mockFetch.mockImplementation(async () => Response.json({ always_approve: false }))

    renderAs('viewer-a')
    await expect(getCaptchaConfig()).resolves.toEqual({ always_approve: false })
    renderAs('viewer-b')
    await expect(getCaptchaConfig()).resolves.toEqual({ always_approve: false })

    expect(mockFetch).toHaveBeenCalledOnce()
  })
})
