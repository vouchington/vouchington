import { describe, expect, it } from 'vitest'
import { expectNoServerErrors } from '../../helpers/assertions.mts'
import { createTestAuthCookies } from '../../helpers/auth.mts'
import { WebIntegrationClient } from '../../helpers/client.mts'
import { PLAYWRIGHT_CHROME_UA, TEST_USER_ID } from '../../helpers/constants.mts'

// Only the Explore tree already contains the (public) route group.
const home = ['', { children: ['__PAGE__', {}] }]
const explore = [
  '',
  { children: ['(public)', { children: ['explore', { children: ['__PAGE__', {}] }] }] },
]

describe('Flight navigation through the Worker', () => {
  const workerOrigin = process.env.WEB_INTEGRATION_WORKER_ORIGIN
  const traceOrigin = process.env.WEB_INTEGRATION_TRACE_ORIGIN
  const artifactsDir = process.env.WEB_INTEGRATION_ARTIFACTS_DIR
  const placeholder = process.env.WEB_INTEGRATION_CACHE_PLACEHOLDER_NONCE
  if (!workerOrigin || !traceOrigin || !artifactsDir || !placeholder) {
    throw new Error('Web integration environment is not configured')
  }

  const flight = async (
    client: WebIntegrationClient,
    tree: unknown[],
    mode: 'navigation' | 'prefetch',
    locale: 'en' | 'es',
    path = '/plans',
  ) => {
    const response = await client.request(path, {
      userAgent: PLAYWRIGHT_CHROME_UA,
      headers: {
        accept: 'text/x-component',
        rsc: '1',
        'accept-language': locale,
        'next-router-state-tree': encodeURIComponent(JSON.stringify(tree)),
        ...(mode === 'prefetch' ? { 'next-router-prefetch': '1' } : {}),
      },
    })
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('text/x-component')
    expect(response.headers.get('x-voucha-cache')).toBe('BYPASS')
    expect(response.headers.get('cache-control')).toContain('no-store')
    const url = new URL(response.url)
    expect(url.pathname).toBe('/plans')
    expect(url.searchParams.get('_rsc')).toBeTruthy()
    const body = await response.text()
    const requests = await client.getTraceRequests(response.headers.get('x-request-id'))
    expectNoServerErrors(requests, '/plans')
    const paths = requests.map(request => request.path)
    const nonce = response.headers.get('content-security-policy')?.match(/'nonce-([0-9a-f]+)'/)?.[1]
    if (!nonce) throw new Error('Missing Flight CSP nonce')
    expect(body).not.toContain(placeholder)
    expect(body.includes(nonce)).toBe(mode === 'navigation')
    if (mode === 'navigation') {
      const heading = locale === 'es' ? 'Planes' : 'Plans'
      expect(body).toContain(`"plans-page-heading","children":"${heading}"`)
      expect(paths.filter(pathname => pathname === '/api/v1/memberships/plans')).toHaveLength(1)
    } else {
      expect(body).toContain('"plans"')
      expect(body).not.toContain('plans-page-heading')
      expect(paths).toEqual([])
    }
    return {
      path: url.pathname + url.search,
      nonce,
      requestedMembership: paths.includes('/api/v1/memberships/me'),
      renderedMembership: body.includes('"__entity_type":"membership"'),
    }
  }

  it('separates router trees and prefetches while the same URL renders a different locale', async () => {
    const probe = async (tree: unknown[], mode: 'navigation' | 'prefetch') => {
      const client = new WebIntegrationClient(workerOrigin, traceOrigin, artifactsDir)
      // Let Next supply the build's _rsc URL, then replay that exact URL.
      const first = await flight(client, tree, mode, 'en')
      const repeat = await flight(client, tree, mode, 'en', first.path)
      const spanish = await flight(client, tree, mode, 'es', first.path)
      expect(repeat.path).toBe(first.path)
      expect(spanish.path).toBe(first.path)
      expect(new Set([first.nonce, repeat.nonce, spanish.nonce]).size).toBe(3)
      return first.path
    }
    const variants = await Promise.all([
      probe(home, 'navigation'),
      probe(home, 'prefetch'),
      probe(explore, 'navigation'),
      probe(explore, 'prefetch'),
    ])
    expect(new Set(variants).size).toBe(4)
  })

  it('isolates the same navigation before, during and after a signed-in session', async () => {
    const client = new WebIntegrationClient(workerOrigin, traceOrigin, artifactsDir)
    const first = await flight(client, home, 'navigation', 'en')
    const { dt, st } = await createTestAuthCookies(TEST_USER_ID, PLAYWRIGHT_CHROME_UA)
    client.setCookie('dt', dt)
    client.setCookie('st', st)
    const signedIn = await flight(client, home, 'navigation', 'en', first.path)
    client.clearCookies()
    const signedOut = await flight(client, home, 'navigation', 'en', first.path)
    expect(signedIn.path).toBe(first.path)
    expect(signedOut.path).toBe(first.path)
    for (const result of [first, signedOut]) {
      expect(result.requestedMembership).toBe(false)
      expect(result.renderedMembership).toBe(false)
    }
    expect(signedIn.requestedMembership).toBe(true)
    expect(signedIn.renderedMembership).toBe(true)
  })
})
