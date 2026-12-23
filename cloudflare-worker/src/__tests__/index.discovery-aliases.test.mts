import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LANDING_PATHS } from '@ts-shared/route-classification'
import worker from '../index.mts'
import { ARTICLE_REDIRECTS } from '../inline-responses.mts'
import {
  createContext,
  restoreGlobals,
  setupMemoryCaches,
} from '../../test-helpers/src/mock-env.mts'
import { requiredMockCall } from '../../test-helpers/src/required-mock-call.mts'
import type { Env } from '../types.mts'

describe('worker fetch handler - discovery headers and aliases', () => {
  beforeEach(() => {
    setupMemoryCaches()
  })

  afterEach(() => {
    restoreGlobals()
    vi.restoreAllMocks()
  })

  it('sends every retired article straight to a published page', () => {
    expect(ARTICLE_REDIRECTS.size).toBeGreaterThan(0)
    const destinations = [...ARTICLE_REDIRECTS.values()]
    const landings = destinations.filter(path => path.startsWith('/explore/'))
    const chained = destinations.filter(path =>
      ARTICLE_REDIRECTS.has(path.replace('/article/', '')),
    )

    expect(LANDING_PATHS).toEqual(expect.arrayContaining(landings))
    expect(chained).toEqual([])
  })

  it('rewrites plural .md aliases with matching post type filters', async () => {
    let capturedRequest: Request | undefined
    globalThis.fetch = vi.fn<VitestLooseMock>((request: Request) => {
      capturedRequest = request
      return Promise.resolve(new Response('markdown'))
    }) as unknown as typeof fetch

    const env: Env = {
      BACKEND_ORIGIN: 'https://backend.example.com',
      WEB_ORIGIN: 'https://web.example.com',
    }

    await worker.fetch(
      new Request('https://voucha.ai/reviews.md?limit=10&after=cursor&post_types=story'),
      env,
      createContext(env),
    )

    const capturedUrl = new URL(capturedRequest?.url ?? '')
    expect(capturedUrl.origin).toBe('https://backend.example.com')
    expect(capturedUrl.pathname).toBe('/md/posts')
    expect(capturedUrl.searchParams.get('limit')).toBe('10')
    expect(capturedUrl.searchParams.get('after')).toBe('cursor')
    expect(capturedUrl.searchParams.get('post_types')).toBe('review')
  })

  it.each(['credit-cards', '%63redit-cards'])(
    'varies agent-facing experience Markdown for %s by supported language',
    async slug => {
      const env: Env = {
        BACKEND_ORIGIN: 'https://backend.example.com',
      }
      const context = createContext(env)
      const dispatch = vi.spyOn(context.exports.CachedOrigin, 'fetch').mockImplementation(request =>
        Promise.resolve(
          new Response(request.headers.get('accept-language'), {
            headers: { 'content-type': 'text/markdown', vary: 'Accept-Language' },
          }),
        ),
      )
      const response = await worker.fetch(
        new Request(`https://voucha.ai/md/explore/${slug}`, {
          headers: { 'user-agent': 'ClaudeBot', 'accept-language': 'fr-CA,fr;q=0.8' },
        }),
        env,
        context,
      )

      expect(response.status).toBe(200)
      expect(await response.text()).toBe('fr')
      expect(response.headers.get('vary')).toContain('Accept-Language')
      const [, init] = requiredMockCall(dispatch.mock.calls, 0)
      expect(init.props).toMatchObject({ audience: 'bot', lang: 'fr' })
    },
  )

  it.each([
    ['/article/credit-card-experiences-guide', '/explore/credit-cards'],
    ['/article/credit-card-data-points-guide.md', '/md/explore/credit-cards'],
    ['/md/posts/travel-loyalty-optimization?post_types=article', '/md/explore/airline-loyalty'],
    ['/article/for-churners/', '/explore/credit-cards'],
    ['/article/for-influencers', '/explore/referral-landing-page'],
    ['/article/what-is-churning?ref=bookmark', '/explore/credit-card-churning?ref=bookmark'],
    ['/article/why-voucha.md', '/md/explore/why-voucha'],
    ['/article/for-ai-practitioners?ref=bookmark', '/article/switching-ai-tools?ref=bookmark'],
    ['/article/voucha-chat-explained.md', '/article/about.md'],
    ['/article/data-points-explained.md', '/article/experiences-explained.md'],
  ])('permanently redirects %s to %s', async (source, destination) => {
    const env: Env = { BACKEND_ORIGIN: 'https://backend.example.com' }
    const response = await worker.fetch(
      new Request(`https://voucha.ai${source}`),
      env,
      createContext(env),
    )

    expect(response.status).toBe(308)
    expect(response.headers.get('location')).toBe(`https://voucha.ai${destination}`)
  })

  it('rewrites markdown alias families to backend markdown routes', async () => {
    const fetchOrigin = vi.fn<(request: Request) => Promise<Response>>(() =>
      Promise.resolve(new Response('markdown')),
    )
    globalThis.fetch = fetchOrigin as unknown as typeof fetch

    const env: Env = {
      BACKEND_ORIGIN: 'https://backend.example.com',
      WEB_ORIGIN: 'https://web.example.com',
    }

    const cases = [
      ['/articles.md', '/md/posts', 'post_types=article'],
      ['/blog.md', '/md/posts', 'post_types=blog_post'],
      ['/experiences.md', '/md/posts', 'post_types=experience'],
      ['/discussions.md', '/md/posts', 'post_types=discussion'],
      ['/reviews.md', '/md/posts', 'post_types=review'],
      ['/stories.md', '/md/posts', 'post_types=story'],
      ['/topics.md', '/md/topics', ''],
      ['/review/amex-gold.md', '/md/posts/amex-gold', 'post_types=review'],
      ['/blog-post/points-news.md', '/md/posts/points-news', 'post_types=blog_post'],
      ['/card/amex-gold.md', '/md/topics/amex-gold', 'topic_types=card'],
      [
        '/rewards-program/chase-ultimate-rewards.md',
        '/md/topics/chase-ultimate-rewards',
        'topic_types=rewards_program',
      ],
      ['/user/jong.md', '/md/users/jong', ''],
    ] as const

    for (const [path] of cases) {
      await worker.fetch(new Request(`https://voucha.ai${path}`), env, createContext(env))
    }

    const capturedRequests = fetchOrigin.mock.calls.map(([request]) => request)
    expect(capturedRequests).toHaveLength(cases.length)
    cases.forEach(([, expectedPath, expectedSearch], index) => {
      const capturedUrl = new URL(capturedRequests[index]?.url ?? '')
      expect(capturedUrl.origin).toBe('https://backend.example.com')
      expect(capturedUrl.pathname).toBe(expectedPath)
      expect(capturedUrl.searchParams.toString()).toBe(expectedSearch)
    })
  })

  it('does not rewrite unsafe dot-segment markdown aliases to the backend', async () => {
    const fetchSpy = vi.fn<VitestLooseMock>(() => Promise.resolve(new Response('web')))
    globalThis.fetch = fetchSpy as unknown as typeof fetch

    const env: Env = {
      BACKEND_ORIGIN: 'https://backend.example.com',
      WEB_ORIGIN: 'https://web.example.com',
    }

    await worker.fetch(new Request('https://voucha.ai/review/..md'), env, createContext(env))
    await worker.fetch(new Request('https://voucha.ai/topic/.md'), env, createContext(env))

    const origins = fetchSpy.mock.calls.map(([request]) => new URL((request as Request).url).origin)
    expect(origins).toEqual(['https://web.example.com', 'https://web.example.com'])
  })

  it('appends discovery links to origin link headers', async () => {
    globalThis.fetch = vi.fn<VitestLooseMock>(() =>
      Promise.resolve(
        new Response('ok', {
          headers: { link: '</_next/app.css>; rel=preload; as=style' },
        }),
      ),
    ) as unknown as typeof fetch

    const env: Env = {
      BACKEND_ORIGIN: 'https://backend.example.com',
      SITE_ORIGIN: 'https://voucha.ai',
      WEB_ORIGIN: 'https://web.example.com',
    }

    const response = await worker.fetch(
      new Request('https://voucha.ai/news'),
      env,
      createContext(env),
    )
    const link = response.headers.get('link')

    expect(link).toContain('</_next/app.css>; rel=preload; as=style')
    expect(link).toContain('<https://voucha.ai/llms.txt>; rel="service-desc"')
  })
})
