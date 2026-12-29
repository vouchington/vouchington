import { strict as assert } from 'node:assert'
import { randomBytes } from 'node:crypto'
import { finalizeCachedOriginResponse } from '../src/cached-origin-response.mts'

// Local Wrangler always calls CachedOrigin. Check the response the platform would see,
// before the gateway replaces its cache policy and nonce for the browser.
export async function checkHtmlCacheFill(port: number, send: typeof fetch = fetch) {
  const placeholder = randomBytes(32).toString('hex')
  const origin = new URL(`http://127.0.0.1:${port}/`)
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
  await Promise.all(
    ['/', '/posts', '/explore', '/plans'].map(async pathname => {
      const response = await send(new URL(pathname, origin), options)
      assert.equal(response.status, 200, pathname)
      assert.equal(
        response.headers.get('cache-control'),
        'public',
        `${pathname}: Origin Cache-Control was ${response.headers.get('cache-control')}`,
      )
      const audience = pathname === '/plans' ? 'bot' : 'anon'
      const shared = await finalizeCachedOriginResponse(response, {
        audience,
        env: { CACHE_PLACEHOLDER_NONCE: placeholder },
        pathname,
        target: 'web',
      })
      assert.equal(
        shared.headers.get('cache-control'),
        audience === 'bot'
          ? 'public, max-age=86400, stale-while-revalidate=172800, stale-if-error=86400'
          : 'public, max-age=30, stale-while-revalidate=0, stale-if-error=0',
        pathname,
      )
      assert.equal(shared.headers.get('cache-tag'), 'html,legal-removal')
      const html = await shared.text()
      assert.ok(html.includes(`nonce="${placeholder}"`), 'Expected placeholder in HTML')
      assert.ok(!html.includes('<!--$?-->'), `Late Suspense boundary on ${pathname}`)
      // The smoke backend deliberately returns 404 for the plans catalog.
      if (pathname === '/plans') assert.ok(html.includes('plans-page-heading'))
    }),
  )
  const tokenPage = await send(new URL('/email/unsubscribe?token=example', origin), options)
  assert.equal(tokenPage.status, 200)
  assert.ok((await tokenPage.text()).includes('news_digest'))
  assert.match(tokenPage.headers.get('cache-control') ?? '', /private/)
}

if (import.meta.main) await checkHtmlCacheFill(Number(process.argv[2]))
