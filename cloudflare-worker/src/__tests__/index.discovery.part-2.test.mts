import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import worker from '../index.mts'

import {
  createContext,
  restoreGlobals,
  setupMemoryCaches,
} from '../../test-helpers/src/mock-env.mts'

import type { Env } from '../types.mts'

const baseEnv: Env = {
  BACKEND_ORIGIN: 'https://backend.example.com',
  SITEMAPS_ORIGIN: 'https://sitemaps.example.com',
  SITE_ORIGIN: 'https://voucha.ai',
  WEB_ORIGIN: 'https://web.example.com',
}

describe('worker fetch handler - machine-readable discovery', () => {
  beforeEach(() => {
    setupMemoryCaches()
  })

  afterEach(() => {
    restoreGlobals()
    vi.restoreAllMocks()
  })

  // The web app adds each page's feed to its metadata; it knows which profiles are unlisted.
  it.each(['/user/jongle', '/card/chase-sapphire-reserve/reviews'])(
    'advertises only site-wide resources on %s, leaving its RSS feed to the page',
    async path => {
      globalThis.fetch = vi.fn<VitestLooseMock>(() =>
        Promise.resolve(new Response('ok')),
      ) as unknown as typeof fetch

      const response = await worker.fetch(
        new Request(`https://voucha.ai${path}`),
        baseEnv,
        createContext(),
      )

      expect(response.headers.get('link')).toContain('<https://voucha.ai/llms.txt>')
      expect(response.headers.get('link')).not.toContain('application/rss+xml')
    },
  )

  it('does not add discovery Link headers to private or authenticated surfaces', async () => {
    globalThis.fetch = vi.fn<VitestLooseMock>(() =>
      Promise.resolve(new Response('ok')),
    ) as unknown as typeof fetch

    const privateUrls = [
      'https://voucha.ai/my/profile',
      'https://voucha.ai/api/v1/my/profile',
      'https://voucha.ai/My/profile',
      'https://voucha.ai/API/v1/my/profile',
      'https://voucha.ai/growth',
      'https://voucha.ai/topic/abc-123/settings/about',
      'https://voucha.ai/topic/abc-123/tags/topic',
      'https://voucha.ai/referral-program/abc-123/validations/new',
      'https://voucha.ai/story/foo/tags/topic',
      'https://voucha.ai/user/jongle/admin',
      'https://voucha.ai/user/jongle/rss-feed-items/saved',
      'https://voucha.ai/user/jongle/rss-feed-items/hidden',
      'https://voucha.ai/user/jongle/rss-feed-items/viewed',
      'https://voucha.ai/user/jongle/rss-feeds/subscribed',
      'https://voucha.ai/user/jongle/rss-feeds/muted',
      'https://voucha.ai/user/jongle/posts/saved',
      'https://voucha.ai/user/jongle/posts/hidden',
      'https://voucha.ai/user/jongle/posts/following',
      'https://voucha.ai/user/jongle/posts/subscribed',
      'https://voucha.ai/user/jongle/topics/blocked',
      'https://voucha.ai/user/jongle/topics/muted',
      'https://voucha.ai/user/jongle/topics/viewed',
      'https://voucha.ai/user/jongle/topics/subscribed-posts',
      'https://voucha.ai/user/jongle/topics/subscribed-news',
      'https://voucha.ai/user/jongle/topics/dismissed-recommendations',
      'https://voucha.ai/user/jongle/users/blocked',
      'https://voucha.ai/user/jongle/users/muted',
      'https://voucha.ai/user/jongle/users/subscribed-posts',
      'https://voucha.ai/user/jongle/users/dismissed-recommendations',
      'https://voucha.ai/user/jongle/urls/saved',
      'https://voucha.ai/user/jongle/domains/blocked',
      'https://voucha.ai/user/jongle/domains/muted',
      'https://voucha.ai/user/jongle/communities/saved',
      'https://voucha.ai/user/jongle/communities/proxy-following',
      'https://voucha.ai/user/jongle/communities/proxy-muted',
      'https://voucha.ai/communities/test-community/settings',
      'https://voucha.ai/users',
      'https://voucha.ai/urls',
      'https://voucha.ai/topic-recommendations/create',
    ]

    const responses = await Promise.all(
      privateUrls.map(url => worker.fetch(new Request(url), baseEnv, createContext())),
    )
    responses.forEach(response => expect(response.headers.get('link')).toBeNull())
  })

  it('does not suppress public paths that only share a private route prefix string', async () => {
    globalThis.fetch = vi.fn<VitestLooseMock>(() =>
      Promise.resolve(new Response('ok')),
    ) as unknown as typeof fetch

    const response = await worker.fetch(
      new Request('https://voucha.ai/monitoring-dashboard'),
      baseEnv,
      createContext(),
    )

    expect(response.headers.get('link')).toContain('<https://voucha.ai/llms.txt>')
  })

  it('keeps public comment permalinks discoverable', async () => {
    globalThis.fetch = vi.fn<VitestLooseMock>(() =>
      Promise.resolve(new Response('ok')),
    ) as unknown as typeof fetch

    const response = await worker.fetch(
      new Request('https://voucha.ai/review/some-post/comment/comment-id'),
      baseEnv,
      createContext(),
    )

    expect(response.headers.get('link')).toContain('<https://voucha.ai/llms.txt>')
  })

  it('keeps public collection pages discoverable while excluding their create children', async () => {
    globalThis.fetch = vi.fn<VitestLooseMock>(() =>
      Promise.resolve(new Response('ok')),
    ) as unknown as typeof fetch

    const publicResponse = await worker.fetch(
      new Request('https://voucha.ai/reviews'),
      baseEnv,
      createContext(),
    )
    const createResponse = await worker.fetch(
      new Request('https://voucha.ai/reviews/create'),
      baseEnv,
      createContext(),
    )

    expect(publicResponse.headers.get('link')).toContain('<https://voucha.ai/llms.txt>')
    expect(createResponse.headers.get('link')).toBeNull()
  })
})
