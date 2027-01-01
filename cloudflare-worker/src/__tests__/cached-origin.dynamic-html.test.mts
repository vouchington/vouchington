import { describe, expect, it } from 'vitest'
import { finalizeCachedOriginResponse } from '../cached-origin-response.mts'

const input = {
  audience: 'anon',
  env: { CACHE_PLACEHOLDER_NONCE: 'placeholder-secret-at-least-32-chars' },
  target: 'web',
  pathname: '/posts',
} as const

function documentResponse(extra: Record<string, string> = {}, status = 200) {
  return new Response('<main>Posts</main>', {
    status,
    headers: { 'content-type': 'text/html', 'cache-control': 'public', ...extra },
  })
}

describe('signed-out HTML', () => {
  it.each([
    ['anon', 'public, max-age=30, stale-while-revalidate=0, stale-if-error=0'],
    ['bot', 'public, max-age=86400, stale-while-revalidate=172800, stale-if-error=86400'],
  ] as const)('applies the HTML freshness and stale policy for %s', async (audience, policy) => {
    const response = await finalizeCachedOriginResponse(documentResponse(), { ...input, audience })
    expect(response.headers.get('cache-control')).toBe(policy)
    expect(await response.text()).toBe('<main>Posts</main>')
  })

  it.each([
    ['a private directive', { 'cache-control': 'private, no-store' }],
    ['no public directive', { 'cache-control': 'max-age=30' }],
    ['a new cookie', { 'set-cookie': 'session=abc' }],
    ['an unkeyed variant', { vary: '*' }],
  ] as const)('rejects %s', async (_reason, headers) => {
    const response = await finalizeCachedOriginResponse(documentResponse(headers), input)
    expect(response.headers.get('cache-control')).toContain('no-store')
    expect(response.headers.has('cache-tag')).toBe(false)
  })

  it('requires a valid placeholder and rejects partial HTML', async () => {
    const missing = await finalizeCachedOriginResponse(documentResponse(), { ...input, env: {} })
    const partial = await finalizeCachedOriginResponse(documentResponse({}, 206), input)
    expect(missing.headers.get('cache-control')).toContain('no-store')
    expect(partial.headers.get('cache-control')).toContain('no-store')
  })
})
