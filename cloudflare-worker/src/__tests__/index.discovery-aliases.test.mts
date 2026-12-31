import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import worker from '../index.mts'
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

  it('passes a .md URL and its query to the backend unchanged', async () => {
    const fetchOrigin = vi.fn<(request: Request) => Promise<Response>>(() =>
      Promise.resolve(new Response('markdown')),
    )
    globalThis.fetch = fetchOrigin as unknown as typeof fetch
    const env: Env = {
      BACKEND_ORIGIN: 'https://backend.example.com',
      WEB_ORIGIN: 'https://web.example.com',
    }

    await worker.fetch(
      new Request('https://voucha.ai/reviews.md?after=cursor&limit=10'),
      env,
      createContext(env),
    )

    const [request] = requiredMockCall(fetchOrigin.mock.calls, 0)
    expect(request.url).toBe('https://backend.example.com/reviews.md?after=cursor&limit=10')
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
