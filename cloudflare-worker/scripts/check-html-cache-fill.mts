import { strict as assert } from 'node:assert'
import { randomBytes } from 'node:crypto'
import { finalizeCachedOriginResponse } from '../src/cached-origin-response.mts'

// Local Wrangler always calls CachedOrigin. Check the response the platform would see,
// before the gateway replaces its cache policy and nonce for the browser.
export async function checkHtmlCacheFill(port: number, send: typeof fetch = fetch) {
  const placeholder = randomBytes(32).toString('hex')
  const origin = new URL(`http://127.0.0.1:${port}/explore`)
  const options = {
    headers: {
      'x-voucha-request-kind': 'cache-fill',
      'x-nonce': placeholder,
      'content-security-policy': `script-src 'self' 'nonce-${placeholder}'`,
      'accept-encoding': 'identity',
    },
    redirect: 'error' as const,
    signal: AbortSignal.timeout(30_000),
  }
  const response = await send(origin, options)
  assert.equal(response.status, 200)
  const shared = await finalizeCachedOriginResponse(response, {
    audience: 'anon',
    env: { CACHE_PLACEHOLDER_NONCE: placeholder },
    pathname: origin.pathname,
    target: 'web',
  })
  assert.match(
    shared.headers.get('cache-control') ?? '',
    /^public, max-age=[1-9]/,
    `Explore rejected by Workers Cache. Origin Cache-Control was ${response.headers.get('cache-control')}, Vary was ${response.headers.get('vary')}`,
  )
  assert.equal(shared.headers.get('cache-tag'), 'html,legal-removal')
  assert.ok(
    (await shared.text()).includes(`nonce="${placeholder}"`),
    'Expected placeholder in HTML',
  )

  // Fail closed on a new Suspense boundary or a changed production envelope.
  const home = await send(new URL('/', origin), options)
  assert.equal(home.status, 200)
  const complete = await finalizeCachedOriginResponse(home, {
    audience: 'anon',
    env: { CACHE_PLACEHOLDER_NONCE: placeholder },
    pathname: '/',
    target: 'web',
  })
  assert.match(complete.headers.get('cache-control') ?? '', /^public, max-age=[1-9]/)
  assert.ok((await complete.text()).includes('trending-topics-aside-heading'))

  // The smoke backend deliberately returns 404 for the plans catalog.
  const fallback = await send(new URL('/plans', origin), options)
  assert.equal(fallback.status, 200)
  assert.equal(fallback.headers.get('x-voucha-public-document'), '1')
  const privateDocument = await finalizeCachedOriginResponse(fallback, {
    audience: 'bot',
    env: { CACHE_PLACEHOLDER_NONCE: placeholder },
    pathname: '/plans',
    target: 'web',
  })
  assert.equal(privateDocument.headers.get('cache-control'), 'private, no-store')
  assert.ok((await privateDocument.text()).includes('plans-page-heading'))
}

if (import.meta.main) await checkHtmlCacheFill(Number(process.argv[2]))
