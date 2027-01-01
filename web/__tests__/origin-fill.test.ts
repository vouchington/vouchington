import { describe, expect, it, vi } from 'vitest'
import unmatched from '../app/[...unmatched]/page'
import { fetchOriginFill } from '../lib/api/__tests__/origin-smoke.mts'

describe('origin cache fills', () => {
  it('sends unmatched URLs to the Next.js 404 boundary', () => {
    expect(() => unmatched()).toThrow('NEXT_HTTP_ERROR_FALLBACK;404')
  })

  it('probes the original redirect with the fill nonce and supplied credentials', async () => {
    using request = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(null, { status: 308 }))
    await fetchOriginFill(3000, '/data-points', 'sample', { cookie: '1' })
    expect(request).toHaveBeenCalledWith(
      new URL('http://127.0.0.1:3000/data-points'),
      expect.objectContaining({
        redirect: 'manual',
        headers: {
          cookie: '1',
          'x-voucha-request-kind': 'cache-fill',
          'x-nonce': 'sample',
          'content-security-policy': "script-src 'self' 'nonce-sample'",
        },
      }),
    )
  })
})
