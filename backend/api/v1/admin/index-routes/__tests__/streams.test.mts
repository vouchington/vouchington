import { ClientRequest } from 'node:http'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createMigrationStatusFixture } from '@voucha/test-helpers/migration-status-fixture'
import { createTestUser } from '@voucha/test-helpers'
import type { PrivateUser } from '@services/users/types'

type StreamCapture = {
  body: string
  contentType: string
}

let admin: PrivateUser
let regularUser: PrivateUser

describe('Admin SSE stream routes', () => {
  beforeAll(async () => {
    ;[admin, regularUser] = await Promise.all([
      createTestUser({ administrator: true }),
      createTestUser(),
    ])
  })

  describe('GET /api/v1/admin/postgresql/stream', () => {
    it('returns 403 for non-admin users', async () => {
      const request = createRequest()
      await request.authenticateAs(regularUser)
      await request.get('/api/v1/admin/postgresql/stream').expect(403)
    })

    it('publishes initial and periodic snapshots and stops the ticker when the client disconnects', async () => {
      const request = createRequest()
      await request.authenticateAs(admin)
      await createMigrationStatusFixture()

      const capture = await captureAdminStream(request, '/api/v1/admin/postgresql/stream', {
        tickerIntervalMs: 30_000,
      })

      expect(capture.contentType).toContain('text/event-stream')
      const snapshots = snapshotPayloads(capture.body).map(data => JSON.parse(data) as unknown)
      expect(snapshots).toHaveLength(2)
      for (const snapshot of snapshots) {
        expect(snapshot).toMatchObject({ total: 2, pending: ['m25-owned-pending.mts'] })
        expect(snapshot).toHaveProperty('applied', [expect.any(String)])
      }
    })
  })

  describe('GET /api/v1/admin/valkey/stream', () => {
    it('returns 403 for non-admin users', async () => {
      const request = createRequest()
      await request.authenticateAs(regularUser)
      await request.get('/api/v1/admin/valkey/stream').expect(403)
    })

    it('publishes initial and periodic snapshots and stops the ticker when the client disconnects', async () => {
      const request = createRequest()
      await request.authenticateAs(admin)

      const capture = await captureAdminStream(request, '/api/v1/admin/valkey/stream', {
        tickerIntervalMs: 10_000,
      })

      expect(capture.contentType).toContain('text/event-stream')
      const snapshots = snapshotPayloads(capture.body).map(data => JSON.parse(data) as unknown)
      expect(snapshots).toHaveLength(2)
      for (const snapshot of snapshots) expect(snapshot).toHaveProperty('groups')
    })
  })
})

async function captureAdminStream(
  request: ReturnType<typeof createRequest>,
  path: string,
  options: { tickerIntervalMs: number },
): Promise<StreamCapture> {
  let contentType = ''
  const chunks: string[] = []
  const tickerStopped = Promise.withResolvers<void>()
  let response: { destroy(): void } | undefined
  const responseClosed = Promise.withResolvers<void>()
  const req = request.get(path).set('Accept', 'text/event-stream').timeout(5000).buffer(false)

  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  const clearFakeInterval = globalThis.clearInterval
  vi.spyOn(globalThis, 'clearInterval').mockImplementation(handle => {
    clearFakeInterval(handle)
    tickerStopped.resolve()
  })

  try {
    await new Promise<void>((resolve, reject) => {
      let advanced = false

      req.on(
        'response',
        (res: {
          headers: Record<string, string>
          on: (event: string, fn: (...args: unknown[]) => void) => void
          destroy: () => void
          once: (event: string, fn: () => void) => void
        }) => {
          response = res
          res.once('close', () => responseClosed.resolve())
          contentType = res.headers['content-type'] ?? ''
          res.on('data', (...args: unknown[]) => {
            chunks.push(String(args[0]))
            const snapshotCount = snapshotPayloads(chunks.join('')).length
            if (snapshotCount >= 2) {
              res.destroy()
              resolve()
              return
            }
            if (snapshotCount === 1 && !advanced) {
              advanced = true
              void vi.advanceTimersByTimeAsync(options.tickerIntervalMs).catch(reject)
            }
          })
          res.on('error', () => resolve())
        },
      )

      req.on('error', (err: Error) => {
        if (contentType || chunks.length > 0) resolve()
        else reject(err)
      })
      req.catch(() => {
        if (contentType || chunks.length > 0) resolve()
      })
    })

    await tickerStopped.promise

    return { body: chunks.join(''), contentType }
  } finally {
    try {
      const transport = req.req
      const transportClosed =
        transport instanceof ClientRequest && !transport.closed
          ? new Promise<void>(resolve => {
              transport.once('close', () => resolve())
            })
          : Promise.resolve()
      req.abort()
      response?.destroy()
      if (response) await responseClosed.promise
      await transportClosed
    } finally {
      // Drain retained restorers before restoring real timer globals.
      vi.restoreAllMocks()
      vi.useRealTimers()
    }
  }
}

// A data event can contain part of a frame. Only advance the clock or
// disconnect once the complete snapshot has arrived.
function snapshotPayloads(body: string): string[] {
  return Array.from(body.matchAll(/event: snapshot\ndata: ([^\n]+)\n\n/g), match => match[1]!)
}
