// Invoked by bun-fetch-policy.test.mts. This fixture must fail in the shared afterEach.
import { createServer } from 'node:http'
import { describe, expect, it } from 'vitest'

describe('Bun fetch', () => {
  it('catches a denied request after a successful local request', async () => {
    const hits: string[] = []
    const server = createServer((request, response) => {
      hits.push(request.url ?? '')
      if (request.url === '/redirect') response.writeHead(302, { location: '/unverified' })
      response.end('fixture')
    })
    await new Promise<void>((done, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', done)
    })
    try {
      const address = server.address()
      if (!address || typeof address === 'string') throw new Error('missing fixture address')
      const origin = `http://127.0.0.1:${address.port}`
      const direct = { proxy: false, method: 'GET' }
      const allowed = await fetch(new URL('/allowed', origin), direct)
      expect(await allowed.text()).toBe('fixture')

      const redirect = new URL('/redirect', origin)
      expect((await fetch(redirect, { ...direct, redirect: 'manual' })).status).toBe(302)
      await expect(fetch(redirect.href, direct)).rejects.toMatchObject({
        code: 'UnexpectedRedirect',
      })

      // Use the same local server as an HTTP proxy. Even an unguarded Bun sends the
      // forbidden request here without resolving its name or contacting another host.
      const options = { proxy: { url: origin, respectNoProxy: false }, method: 'GET' }
      const denied = fetch(new Request('http://denied.invalid/probe'), options)
      await expect(denied).rejects.toMatchObject({ code: 'TEST_NETWORK_ALLOWLIST' })
      expect(hits).toEqual(['/allowed', '/redirect', '/redirect'])
      console.log('Caught policy denial before reaching the fixture')
    } finally {
      server.close()
    }
  })
})
