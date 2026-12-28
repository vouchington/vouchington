import { strict as assert } from 'node:assert'
import { randomBytes } from 'node:crypto'
import { finalizeCachedOriginResponse } from '../src/cached-origin-response.mts'

// Local Wrangler always calls CachedOrigin. Check the response the platform would see,
// before the gateway replaces its cache policy and nonce for the browser.
const placeholder = randomBytes(32).toString('hex')
const origin = new URL(`http://127.0.0.1:${Number(process.argv[2])}`)
const response = await fetch(origin, {
  headers: {
    'x-voucha-request-kind': 'cache-fill',
    'x-nonce': placeholder,
    'content-security-policy': `script-src 'self' 'nonce-${placeholder}'`,
    'accept-encoding': 'identity',
  },
  redirect: 'error',
  signal: AbortSignal.timeout(30_000),
})
assert.equal(response.status, 200)
const shared = finalizeCachedOriginResponse(response, {
  audience: 'anon',
  env: { CACHE_PLACEHOLDER_NONCE: placeholder },
  pathname: '/',
  target: 'web',
})
assert.match(
  shared.headers.get('cache-control') ?? '',
  /^public, max-age=[1-9]/,
  `Homepage rejected by Workers Cache. Origin Cache-Control was ${response.headers.get('cache-control')}, Vary was ${response.headers.get('vary')}`,
)
assert.equal(shared.headers.get('cache-tag'), 'html,legal-removal')
assert.ok((await shared.text()).includes(`nonce="${placeholder}"`), 'Expected placeholder in HTML')
