import { describe, expect, it } from 'vitest'
import { finalizeCachedOriginResponse } from '../cached-origin-response.mts'

const dynamic = 'private, no-cache, no-store, max-age=0, must-revalidate'
const marker = 'x-voucha-public-document'
const nonce = 'placeholder-secret-at-least-32-chars'
const input = {
  audience: 'anon',
  env: { CACHE_PLACEHOLDER_NONCE: nonce },
  target: 'web',
  pathname: '/explore',
} as const

const ready = '<!DOCTYPE html><html data-voucha-public-document="1" lang="en">'
function documentResponse(extra: Record<string, string> = {}, body: BodyInit = ready) {
  return new Response(body, {
    headers: { 'content-type': 'text/html', 'cache-control': dynamic, [marker]: '1', ...extra },
  })
}

describe('anonymous dynamic HTML admission', () => {
  it('applies the audience TTL to an acknowledged fill and consumes the marker', async () => {
    const response = await finalizeCachedOriginResponse(documentResponse(), input)
    expect(response.headers.get('cache-control')).toContain('public, max-age=30,')
    expect(response.headers.has(marker)).toBe(false)
    expect(await response.text()).toBe(ready)
  })

  it.each([
    ['an unexpected public directive', { 'cache-control': 'public' }],
    ['a private directive', { 'cache-control': 'private, no-store' }],
    ['a new cookie', { 'set-cookie': 'session=abc' }],
    ['an unkeyed variant', { vary: '*' }],
    ['an unknown marker', { [marker]: '0' }],
  ] as const)('rejects %s', async (_reason, headers) => {
    const response = await finalizeCachedOriginResponse(documentResponse(headers), input)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(response.headers.has(marker)).toBe(false)
    expect(response.headers.has('cache-tag')).toBe(false)
  })

  it.each(['anon', 'bot'] as const)(
    'rejects degraded 200s for %s even if content echoes the marker',
    async audience => {
      const body = `<!DOCTYPE html><html lang="en">${ready}`
      const response = await finalizeCachedOriginResponse(documentResponse({}, body), {
        ...input,
        audience,
      })
      expect(response.headers.get('cache-control')).toBe('private, no-store')
      expect(response.headers.has('cache-tag')).toBe(false)
      expect(response.headers.has(marker)).toBe(false)
      expect(await response.text()).toBe(body)
    },
  )

  it('accepts a healthy bot fill even when the opening tag spans chunks', async () => {
    const stream = new ReadableStream({
      start(controller) {
        const bytes = new TextEncoder().encode(ready)
        controller.enqueue(bytes.slice(0, 12))
        controller.enqueue(bytes.slice(12))
        controller.close()
      },
    })
    const response = await finalizeCachedOriginResponse(documentResponse({}, stream), {
      ...input,
      audience: 'bot',
    })
    expect(response.headers.get('cache-control')).toContain('public, max-age=')
    expect(await response.text()).toBe(ready)
  })

  it('does not cache a response whose opening bytes fail to arrive', async () => {
    const stream = new ReadableStream({
      start(controller) {
        controller.error(new Error('origin disconnected'))
      },
    })
    const response = await finalizeCachedOriginResponse(documentResponse({}, stream), input)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(response.headers.has('cache-tag')).toBe(false)
    await expect(response.text()).rejects.toThrow('origin disconnected')
  })

  it('keeps unacknowledged documents private', async () => {
    const origin = documentResponse()
    origin.headers.delete(marker)
    const response = await finalizeCachedOriginResponse(origin, input)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
  })

  it('requires a configured nonce and a web origin', async () => {
    const missingNonce = await finalizeCachedOriginResponse(documentResponse(), {
      ...input,
      env: {},
    })
    const backend = await finalizeCachedOriginResponse(documentResponse(), {
      ...input,
      target: 'backend',
    })
    expect(missingNonce.headers.get('cache-control')).toBe('private, no-store')
    expect(backend.headers.get('cache-control')).toBe('private, no-store')
  })
})
