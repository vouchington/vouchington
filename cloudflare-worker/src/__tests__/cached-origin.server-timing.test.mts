import { afterEach, describe, expect, it, vi } from 'vitest'
import { CachedOrigin } from '../cached-origin.mts'

describe('CachedOrigin Server-Timing', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('keeps origin timings out of the response the platform cache stores', async () => {
    globalThis.fetch = vi.fn<VitestLooseMock>(() =>
      Promise.resolve(new Response('ok', { headers: { 'server-timing': 'ttfb;dur=5.0' } })),
    ) as unknown as typeof fetch
    const origin = new CachedOrigin(
      {
        props: { audience: 'anon', isRsc: false },
        waitUntil: () => {},
        passThroughOnException: () => {},
      },
      { BACKEND_ORIGIN: 'https://backend.example.com' },
    )

    const response = await origin.fetch(new Request('https://voucha.ai/api/v1/posts'))

    expect(await response.text()).toBe('ok')
    expect(response.headers.get('server-timing')).toBeNull()
  })
})
