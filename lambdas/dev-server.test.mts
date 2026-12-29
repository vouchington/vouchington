import { execFile as execFileCallback } from 'node:child_process'
import { once } from 'node:events'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { startLambdaDevServer } from './test-helpers/dev-server.mts'
import { PLAYWRIGHT_PODCAST_COVER_URL } from './test-helpers/playwright-image-urls.mts'

const execFile = promisify(execFileCallback)

let origin: string
let server: http.Server | undefined

function request(path: string): Promise<{
  body: Buffer
  headers: http.IncomingHttpHeaders
  status: number
}> {
  return new Promise((resolve, reject) => {
    const req = http.get(`${origin}${path}`, { headers: { accept: 'image/avif,image/webp,*/*' } })
    req.on('error', reject)
    req.on('response', response => {
      const chunks: Buffer[] = []
      response.on('data', chunk => chunks.push(Buffer.from(chunk)))
      response.on('error', reject)
      response.on('end', () =>
        resolve({
          body: Buffer.concat(chunks),
          headers: response.headers,
          status: response.statusCode ?? 0,
        }),
      )
    })
  })
}

describe('Lambda dev server Playwright fixture', () => {
  // The first import loads the whole image-resize graph (sharp, AWS SDK, Sentry init) under v8
  // coverage: about 1.4s on a warm local machine, and the portability runner stalled past the 5s
  // default (merge-group run 46378488419). Re-imports reuse that graph, so only this hook is slow.
  // no-mistakes-timeout-reason: cold import of the real CLI graph under coverage, about 1.4s locally.
  beforeAll(async () => {
    ;({ server, origin } = await startLambdaDevServer())
  }, 30_000)

  afterAll(async () => {
    // A failed beforeAll leaves no server; closing nothing must not replace that failure.
    const started = server
    if (!started) return
    await new Promise<void>((resolve, reject) => {
      started.close(error => {
        if (error) {
          reject(error)
          return
        }
        resolve()
      })
    })
  })

  it('returns a JSON error when response headers cannot be written', async () => {
    const failure = new Error('response header write failed')
    const headerSpy = vi
      .spyOn(http.ServerResponse.prototype, 'setHeader')
      .mockImplementationOnce(() => {
        throw failure
      })
    const errorSpy = vi.spyOn(console, 'error').mockReturnValue(undefined)
    try {
      const response = await request('/not-a-route')

      expect(response.status).toBe(500)
      expect(response.headers['content-type']).toBe('application/json')
      expect(JSON.parse(response.body.toString('utf8'))).toEqual({ error: 'Internal server error' })
      expect(errorSpy).toHaveBeenCalledWith(
        'Lambda dev server error:',
        'GET',
        '/not-a-route',
        failure,
      )
      expect(errorSpy.mock.calls[0]?.[3]).toBe(failure)
    } finally {
      headerSpy.mockRestore()
      errorSpy.mockRestore()
    }
  })

  it('serves the reserved sideload source as a local PNG', async () => {
    const encoded = Buffer.from(PLAYWRIGHT_PODCAST_COVER_URL).toString('base64url')
    const response = await request(`/sideload/v2/${encoded}?w=400`)

    expect(response.status).toBe(200)
    expect(response.headers['cache-control']).toBe('no-store')
    expect(response.headers['content-type']).toBe('image/png')
    expect(response.body.subarray(1, 4).toString('ascii')).toBe('PNG')
  })
})

describe('listen', () => {
  it('prints the requested port in the banner once bound', async () => {
    let target: http.Server | undefined
    vi.stubEnv('IMAGE_LAMBDA_PORT', '12345')
    const logSpy = vi.spyOn(console, 'log').mockReturnValue(undefined)
    try {
      ;({ server: target } = await startLambdaDevServer())

      expect(logSpy).toHaveBeenCalledWith('Lambda dev server: http://localhost:12345')
    } finally {
      logSpy.mockRestore()
      target?.close()
      vi.unstubAllEnvs()
    }
  })

  // The image-lambda smoke test reallocates a port only when the dev server exits and its log
  // contains EADDRINUSE, so a bind collision must crash the real entry point with that text.
  it('exits non-zero with EADDRINUSE when its port is already bound', async () => {
    const blocker = http.createServer()
    blocker.listen(0)
    await once(blocker, 'listening')
    const { port } = blocker.address() as AddressInfo
    try {
      await expect(
        // The smoke script launches Node even when Bun runs this test.
        execFile('node', [fileURLToPath(new URL('dev-server.mts', import.meta.url))], {
          env: { ...process.env, IMAGE_LAMBDA_PORT: String(port) },
          timeout: 4_000,
        }),
      ).rejects.toMatchObject({ code: 1, stderr: expect.stringMatching(/EADDRINUSE/) })
    } finally {
      blocker.close()
    }
  })
})
