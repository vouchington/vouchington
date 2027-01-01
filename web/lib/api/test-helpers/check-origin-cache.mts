import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'

// Exercise standalone Next.js directly, without following the redirect under test.
function fetchOriginFill(
  port: number,
  path: string,
  nonce: string,
  headers: Record<string, string> = {},
) {
  const origin = new URL(`http://127.0.0.1:${port}`)
  return fetch(new URL(path, origin), {
    redirect: 'manual',
    headers: {
      ...headers,
      'x-voucha-request-kind': 'cache-fill',
      'x-nonce': nonce,
      'content-security-policy': `script-src 'self' 'nonce-${nonce}'`,
    },
    signal: AbortSignal.timeout(30_000),
  })
}

const port = Number(process.argv[2])
const nonce = randomBytes(32).toString('hex')
const cases = [
  ['/discussion/missing-post', 404, 'public'],
  ['/unknown/missing-page', 404, 'public'],
  ['/explore/not-a-vertical', 404, 'public'],
  ['/data-points', 308, 'public', '/experiences'],
  ['/compare/zebra-vs-apple', 308, 'public', '/compare/apple-vs-zebra'],
  ['/topic/missing-topic/posts', 404, 'public'],
  ['/topic/former-topic/posts', 308, 'public', '/topic/current-topic/posts'],
  ['/communities?sort=invalid', 307, 'public', '/communities'],
  ['/notification-redirect', 307, 'public', '/'],
  [
    '/notification-redirect?notification_id=019c64e6-3000-7000-8000-000000000001',
    307,
    'public',
    '/',
  ],
] as const

await Promise.all(
  cases.map(async ([path, status, policy, location]) => {
    const response = await fetchOriginFill(port, path, nonce)
    const html = await response.text()
    assert.equal(response.status, status, path)
    assert.equal(response.headers.get('cache-control'), policy, path)
    if (location) assert.equal(response.headers.get('location'), location, path)
    if (status === 404) assert.ok(html.includes(`nonce="${nonce}"`), path)
  }),
)

await Promise.all(
  ['cookie', 'authorization'].map(async name => {
    const response = await fetchOriginFill(port, '/data-points', nonce, { [name]: '1' })
    await response.body?.cancel()
    assert.notEqual(response.headers.get('cache-control'), 'public', name)
  }),
)
