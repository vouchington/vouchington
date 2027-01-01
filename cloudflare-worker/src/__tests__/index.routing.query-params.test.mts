import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mintUuidv7 as mintUUIDv7 } from '@vouchington/session-jwt'
import worker from '../index.mts'
import { createSignedDeviceJwt, createSignedSessionJwt } from '../../test-helpers/jwt-fixtures.mts'
import {
  createContext,
  restoreGlobals,
  setupMemoryCaches,
} from '../../test-helpers/src/mock-env.mts'
import { requiredMockCall } from '../../test-helpers/src/required-mock-call.mts'
import type { Env } from '../types.mts'

const env: Env = {
  BACKEND_ORIGIN: 'https://backend.example.com',
  WEB_ORIGIN: 'https://web.example.com',
  CACHE_PLACEHOLDER_NONCE: 'test-placeholder-nonce-that-is-at-least-32-characters-long',
}

describe('shared dispatch query parameters', () => {
  beforeEach(() => {
    setupMemoryCaches()
    vi.spyOn(globalThis, 'fetch').mockImplementation(input => {
      const request = new Request(input)
      return Promise.resolve(
        new Response(request.url, { headers: { 'content-type': 'text/html' } }),
      )
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    restoreGlobals()
  })

  it.each(['/explore', '/api/v1/posts'])('uses one cache key and origin URL for %s', async path => {
    const context = createContext(env)
    const dispatch = vi.spyOn(context.exports.CachedOrigin, 'fetch')
    for (const search of ['?q=cards&sort=new', '?x=1&sort=new&q=cards', '?q=cards&x=2&sort=new']) {
      await worker.fetch(new Request(`https://voucha.ai${path}${search}`), env, context)
    }
    const [first, init] = requiredMockCall(dispatch.mock.calls, 0)
    expect(dispatch).toHaveBeenCalledTimes(3)
    for (const [request, options] of dispatch.mock.calls) {
      expect([request.url, options.props]).toEqual([first.url, init.props])
    }
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(3)
    for (const [request] of vi.mocked(fetch).mock.calls) {
      expect(new URL(new Request(request).url).search).toBe('?q=cards&sort=new')
    }
  })

  it.each([
    '/login',
    '/oauth/consent',
    '/auth/callback/github',
    '/admin/mq-dashboard',
    '/api/v1/my/profile',
    '/posts?_rsc=nav',
    '/posts',
  ])('forwards the original query on bypass for %s', async path => {
    const context = createContext(env)
    const dispatch = vi.spyOn(context.exports.CachedOrigin, 'fetch')
    const url = new URL(path, 'https://voucha.ai')
    url.searchParams.append('x', '1')
    url.searchParams.append('a', '2')
    url.searchParams.append('x', '3')
    const headers = new Headers()
    if (path === '/posts') {
      const did = mintUUIDv7()
      const device = await createSignedDeviceJwt({ did })
      const session = await createSignedSessionJwt({ did, uid: mintUUIDv7(), sid: mintUUIDv7() })
      headers.set('cookie', `st=${session}; dt=${device}`)
    }
    await worker.fetch(new Request(url, { headers }), env, context)
    expect(dispatch).not.toHaveBeenCalled()
    const [request] = requiredMockCall(vi.mocked(fetch).mock.calls, 0)
    expect(new URL(new Request(request).url).search).toBe(url.search)
  })
})
