// @vitest-environment node

import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getContentLimits } from '@/lib/api/server/content-limits'
import { getReaderLimits, readerPageSize } from '@/lib/reader-page-size'
import { getCaptchaConfig } from '@/lib/api/server/captcha-config'
import { expireSharedReads } from '@/test-helpers/shared-reads'
import { encodeFeatureFlagCookie } from '../shared'
import { getEffectiveServerFeatureFlag, getGlobalServerFeatureFlags } from '../server'
import { DEFAULT_READER_LIMITS } from '@ts-shared/utils/reader-limits'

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

  it('refreshes reader limits together after the shared read expires', async () => {
    renderAs('viewer-a')
    const reader = { empty_page_limit: 2, inline_page_size: 4, compact_page_size: 9 }
    const updated = { empty_page_limit: 1, inline_page_size: 3, compact_page_size: 8 }
    mockFetch.mockResolvedValueOnce(Response.json({ reader }))
    mockFetch.mockResolvedValueOnce(Response.json({ reader: updated }))
    await expect(getReaderLimits()).resolves.toEqual(reader)
    await expect(readerPageSize(true)).resolves.toBe(4)
    await expect(readerPageSize(false)).resolves.toBe(9)
    expireSharedReads()
    await expect(getReaderLimits()).resolves.toEqual(updated)
    await expect(readerPageSize(true)).resolves.toBe(3)
    await expect(readerPageSize(false)).resolves.toBe(8)
    expect(mockFetch).toHaveBeenCalledTimes(2)
  })

  it('uses bounded reader defaults during a failed read and retries on the next render', async () => {
    renderAs('viewer-a')
    const reader = { empty_page_limit: 2, inline_page_size: 4, compact_page_size: 9 }
    mockFetch.mockResolvedValueOnce(new Response(null, { status: 400 }))
    mockFetch.mockResolvedValueOnce(Response.json({ reader }))
    await expect(getReaderLimits()).resolves.toEqual(DEFAULT_READER_LIMITS)
    await expect(getReaderLimits()).resolves.toEqual(reader)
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
