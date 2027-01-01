import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'

import { fetchOriginFill } from '../../lib/api/origin-smoke.mts'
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
  ['/notification-redirect', 307, 'private, no-store', '/'],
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
