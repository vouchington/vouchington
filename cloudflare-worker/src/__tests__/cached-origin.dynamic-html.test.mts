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

function homeResponse(extra: Record<string, string>, body: BodyInit) {
  return documentResponse({ [marker]: 'home', ...extra }, body)
}

const home = { ...input, pathname: '/' }
const boundary = '<!--$--><!--/$-->'
const complete = `${
  ready
}<body><div data-voucha-home="ready"></div><span hidden="" data-voucha-home-aside="ready"></span>${boundary.repeat(
  2,
)}</body></html>`
const encode = (value: string) => new TextEncoder().encode(value)
describe('complete home documents', () => {
  it.each(['anon', 'bot'] as const)(
    'holds the entire %s fill and preserves tags',
    async audience => {
      const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>()
      const writer = writable.getWriter()
      const pending = finalizeCachedOriginResponse(homeResponse({}, readable), {
        ...home,
        audience,
      })
      await writer.write(encode(complete.slice(0, -1)))
      await writer.write(encode('>'))
      await writer.close()
      const response = await pending
      expect(response.headers.get('cache-control')).toContain(
        `public, max-age=${audience === 'anon' ? 30 : 86400},`,
      )
      expect(response.headers.get('cache-tag')).toBe('html,legal-removal')
      expect(await response.text()).toBe(complete)
    },
  )
  it.each([
    complete.slice(0, -1),
    complete.replace('data-voucha-home=', 'missing='),
    complete.replace('data-voucha-home-aside=', 'missing='),
    complete.replace('data-voucha-public-document', 'missing'),
    complete.replace('<!--$-->', '<!--$!-->'),
    complete.replace('<!--$-->', '<!--$?-->'),
    complete.replace(boundary, boundary.repeat(2)),
    complete.replace(boundary, ''),
  ])('serves incomplete HTML privately (%#)', async body => {
    const response = await finalizeCachedOriginResponse(homeResponse({}, body), home)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(response.headers.has('cache-tag')).toBe(false)
    expect(await response.text()).toBe(body)
  })
  it('switches to private passthrough without losing the prefix or waiting for EOF', async () => {
    const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>()
    const writer = writable.getWriter()
    const pending = finalizeCachedOriginResponse(homeResponse({}, readable), home)
    await writer.write(encode(complete))
    await writer.write(new Uint8Array(1024 * 1024))
    const response = await pending
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    const text = response.text()
    await writer.write(encode('tail'))
    await writer.close()
    expect(await text).toBe(`${complete + '\0'.repeat(1024 * 1024)}tail`)
  })
  it('cancels the pending read even when a complete-looking document has arrived', async () => {
    const abort = new AbortController()
    const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>()
    const writer = writable.getWriter()
    const pending = finalizeCachedOriginResponse(homeResponse({}, readable), {
      ...home,
      signal: abort.signal,
    })
    await writer.write(encode(complete))
    abort.abort()
    expect((await pending).headers.get('cache-control')).toBe('private, no-store')
  })
  it('errors on the first read when the origin fails before sending any bytes', async () => {
    const err = new TypeError('disconnected')
    const stream = new ReadableStream<Uint8Array>({ start: controller => controller.error(err) })
    const response = await finalizeCachedOriginResponse(homeResponse({}, stream), home)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    await expect(response.body!.getReader().read()).rejects.toBe(err)
  })
  it.each([ready, complete])(
    'replays held bytes before propagating a broken connection and stays private (%#)',
    async prefix => {
      const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>()
      const writer = writable.getWriter()
      const pending = finalizeCachedOriginResponse(homeResponse({}, readable), home)
      await writer.write(encode(prefix))
      const err = new TypeError('disconnected')
      await writer.abort(err)
      const response = await pending
      expect(response.headers.get('cache-control')).toBe('private, no-store')
      const reader = response.body!.getReader()
      expect(await reader.read()).toEqual({ done: false, value: encode(prefix) })
      await expect(reader.read()).rejects.toBe(err)
    },
  )

  it('requires positive acknowledgement even on an otherwise public home response', async () => {
    const origin = homeResponse({ 'cache-control': 'public' }, complete)
    origin.headers.delete(marker)
    const response = await finalizeCachedOriginResponse(origin, home)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(await response.text()).toBe(complete)
  })

  it('rejects a declared length mismatch even at an apparently clean EOF', async () => {
    const response = await finalizeCachedOriginResponse(
      homeResponse({ 'content-length': String(complete.length + 1) }, complete),
      home,
    )
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(await response.text()).toBe(complete)
  })

  it.each([
    ['content-length', '1048577'],
    ['set-cookie', 'example=value'],
  ])('does not wait for a disqualifying %s', async (name, value) => {
    const headers = { [name]: value }
    const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>()
    const response = await finalizeCachedOriginResponse(homeResponse(headers, readable), home)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    const text = response.text()
    const writer = writable.getWriter()
    await writer.write(encode(complete))
    await writer.close()
    expect(await text).toBe(complete)
  })

  it('rejects the prefix-only acknowledgement on home', async () => {
    const result = await finalizeCachedOriginResponse(documentResponse({}, complete), home)
    expect(result.headers.get('cache-control')).toBe('private, no-store')
  })

  it('forwards downstream cancellation after crossing the cap', async () => {
    const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>()
    const writer = writable.getWriter()
    const pending = finalizeCachedOriginResponse(homeResponse({}, readable), home)
    await writer.write(new Uint8Array(1024 * 1024 + 1))
    const response = await pending
    await response.body?.cancel('visitor left')
    await expect(writer.closed).rejects.toBe('visitor left')
  })
})
