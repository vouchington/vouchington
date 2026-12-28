import { describe, expect, it } from 'vitest'
import { finalizeCachedOriginResponse } from '../cached-origin-response.mts'

const dynamic = 'private, no-cache, no-store, max-age=0, must-revalidate'
const marker = 'x-voucha-public-document'
const nonce = 'placeholder-secret-at-least-32-chars'
const input = {
  audience: 'anon',
  env: { CACHE_PLACEHOLDER_NONCE: nonce },
  target: 'web',
  pathname: '/',
} as const

function documentResponse(extra: Record<string, string> = {}) {
  return new Response('document', {
    headers: { 'content-type': 'text/html', 'cache-control': dynamic, [marker]: '1', ...extra },
  })
}

describe('anonymous dynamic HTML admission', () => {
  it('applies the audience TTL to an acknowledged fill and consumes the marker', async () => {
    const response = finalizeCachedOriginResponse(documentResponse(), input)
    expect(response.headers.get('cache-control')).toContain('public, max-age=30,')
    expect(response.headers.has(marker)).toBe(false)
    expect(await response.text()).toBe('document')
  })

  it.each([
    ['a private directive', { 'cache-control': 'private, no-store' }],
    ['a new cookie', { 'set-cookie': 'session=abc' }],
    ['an unkeyed variant', { vary: '*' }],
    ['an unknown marker', { [marker]: '0' }],
  ] as const)('rejects %s', (_reason, headers) => {
    const response = finalizeCachedOriginResponse(documentResponse(headers), input)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(response.headers.has(marker)).toBe(false)
    expect(response.headers.has('cache-tag')).toBe(false)
  })

  it('keeps unacknowledged documents private', () => {
    const origin = documentResponse()
    origin.headers.delete(marker)
    const response = finalizeCachedOriginResponse(origin, input)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
  })

  it('requires a configured nonce and a web origin', () => {
    const missingNonce = finalizeCachedOriginResponse(documentResponse(), { ...input, env: {} })
    const backend = finalizeCachedOriginResponse(documentResponse(), {
      ...input,
      target: 'backend',
    })
    expect(missingNonce.headers.get('cache-control')).toBe('private, no-store')
    expect(backend.headers.get('cache-control')).toBe('private, no-store')
  })
})
