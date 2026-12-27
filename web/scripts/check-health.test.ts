// @vitest-environment node
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isHealthPageRendered } from './check-health'

describe('Docker health check', () => {
  it.each([
    [200, '<html><span>ok</span></html>', 0],
    [200, '', 1],
    [500, '<span>ok</span>', 1],
  ] as const)(
    'checks the Docker probe exit code for HTTP %i with body %j',
    async (status, body, exitCode) => {
      const server = createServer((request, response) => {
        response.writeHead(request.url === '/healthz' ? status : 404)
        response.end(body)
      })
      server.listen(0, '127.0.0.1')
      await once(server, 'listening')
      try {
        const { port } = server.address() as AddressInfo
        expect(await isHealthPageRendered(port)).toBe(exitCode === 0)
        const child = spawn('bun', [join(import.meta.dirname, 'check-health.ts')], {
          env: { ...process.env, PORT: String(port) },
        })
        const [code] = await once(child, 'exit')
        expect(code).toBe(exitCode)
      } finally {
        server.close()
      }
    },
  )
})
