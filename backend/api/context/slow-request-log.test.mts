import { once } from 'node:events'
import { createServer, request as httpRequest, type ClientRequest } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { sendHttpRequest } from '@voucha/test-helpers/api/http-boundary'
import { runSlowRequestLogTestQuery } from '@voucha/test-helpers/slow-request-log-query'
import {
  createRequestContextListener,
  recordRequestQueryTiming,
} from '@modules/utils/request-context'
import app, { createApiRequestGuardedListener } from '../app.mts'
import { createSlowRequestLogListener } from './slow-request-log.mts'

type Listener = Parameters<typeof createSlowRequestLogListener>[0]

const servers: Array<ReturnType<typeof createServer>> = []

/** Serves `listener` and reports each closed response, after the log line was written. */
async function serve(listener: Listener) {
  let closedCount = 0
  const waiters: Array<{ count: number; resolve: () => void }> = []
  const server = createServer((req, res) => {
    void listener(req, res)
    res.once('close', () => {
      closedCount += 1
      for (const waiter of waiters) if (closedCount >= waiter.count) waiter.resolve()
    })
  })
  servers.push(server)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address() as AddressInfo
  return {
    server,
    port,
    closed: (count: number) =>
      new Promise<void>(resolve => {
        if (closedCount >= count) resolve()
        else waiters.push({ count, resolve })
      }),
  }
}

async function serveLogged(handler: Listener, thresholdMs = 1000) {
  const lines: string[] = []
  const clock = { ms: 0 }
  const server = await serve(
    createRequestContextListener(
      createSlowRequestLogListener(handler, req => (req.url ? '/things/:id' : undefined), {
        thresholdMs,
        now: () => clock.ms,
        log: line => lines.push(line),
      }),
    ),
  )
  return { ...server, lines, clock }
}

function send(port: number, path: string): ClientRequest {
  const request = httpRequest({ host: '127.0.0.1', port, path })
  request.on('error', () => {})
  request.end()
  return request
}

async function get(server: ReturnType<typeof createServer>, path: string): Promise<string> {
  const response = await sendHttpRequest(server, { method: 'GET', path })
  return response.body
}

describe('slow request log', () => {
  afterEach(() => {
    for (const server of servers.splice(0)) {
      server.closeAllConnections()
      server.close()
    }
  })

  it('logs one line with the route pattern and aggregated queries', async () => {
    const server = await serveLogged((_req, res) => {
      recordRequestQueryTiming('listThings', 300)
      recordRequestQueryTiming('listThings', 200)
      recordRequestQueryTiming('loadViewer', 900)
      server.clock.ms += 1200
      res.end('ok')
    })

    await get(server.server, '/things/secret-id?cursor=secret-cursor')
    await server.closed(1)

    expect(server.lines).toEqual([
      '[slow-request] GET /things/:id status=200 total_ms=1200 first_byte_ms=1200 queries=3 summed_query_ms=1400 slowest_queries=loadViewer:1x:900ms,listThings:2x:500ms',
    ])
  })

  it('names only the slowest queries', async () => {
    const server = await serveLogged((_req, res) => {
      for (let index = 1; index <= 7; index += 1) {
        recordRequestQueryTiming(`query${index}`, index)
      }
      server.clock.ms += 1000
      res.end()
    })

    await get(server.server, '/things/1')
    await server.closed(1)

    expect(server.lines[0]).toContain(
      'queries=7 summed_query_ms=28 slowest_queries=query7:1x:7ms,query6:1x:6ms,query5:1x:5ms,query4:1x:4ms,query3:1x:3ms',
    )
  })

  it('writes the line to stdout by default', async () => {
    using stdout = vi.spyOn(console, 'log').mockImplementation(() => {})
    const server = await serve(
      createRequestContextListener(
        createSlowRequestLogListener(
          (_req, res) => res.end('ok'),
          () => '/things/:id',
          { thresholdMs: 0 },
        ),
      ),
    )

    await get(server.server, '/things/1')
    await server.closed(1)

    expect(stdout).toHaveBeenCalledWith(
      expect.stringContaining('[slow-request] GET /things/:id status=200 '),
    )
  })

  it('logs nothing for a fast request', async () => {
    const server = await serveLogged((_req, res) => {
      server.clock.ms += 999
      res.end('ok')
    })

    await get(server.server, '/things/1')
    await server.closed(1)

    expect(server.lines).toEqual([])
  })

  it('counts the work a streamed response does after its headers', async () => {
    const server = await serveLogged((_req, res) => {
      server.clock.ms += 100
      res.writeHead(200, { 'content-type': 'application/json' })
      res.write('[', () => {
        recordRequestQueryTiming('streamRows', 800)
        server.clock.ms += 2000
        res.end(']')
      })
    })

    await get(server.server, '/things/1')
    await server.closed(1)

    expect(server.lines).toEqual([
      '[slow-request] GET /things/:id status=200 total_ms=2100 first_byte_ms=100 queries=1 summed_query_ms=800 slowest_queries=streamRows:1x:800ms',
    ])
  })

  it('keeps the queries of concurrent requests apart', async () => {
    const releaseFirst = Promise.withResolvers<void>()
    const firstStarted = Promise.withResolvers<void>()
    const server = await serveLogged(async (req, res) => {
      if (req.url === '/things/first') {
        firstStarted.resolve()
        await releaseFirst.promise
        recordRequestQueryTiming('firstQuery', 1)
      } else {
        recordRequestQueryTiming('secondQuery', 2)
      }
      server.clock.ms += 1000
      res.end()
    })

    const first = get(server.server, '/things/first')
    await firstStarted.promise
    await get(server.server, '/things/second')
    releaseFirst.resolve()
    await first
    await server.closed(2)

    expect(server.lines).toHaveLength(2)
    expect(server.lines[0]).toContain('queries=1 summed_query_ms=2 slowest_queries=secondQuery')
    expect(server.lines[1]).toContain('queries=1 summed_query_ms=1 slowest_queries=firstQuery')
  })

  it('marks a client abort before the headers', async () => {
    const started = Promise.withResolvers<void>()
    const server = await serveLogged(() => {
      server.clock.ms += 1500
      started.resolve()
    })

    const request = send(server.port, '/things/1')
    await started.promise
    request.destroy()
    await server.closed(1)

    expect(server.lines).toEqual([
      '[slow-request] GET /things/:id status=- client_aborted=true total_ms=1500 first_byte_ms=- queries=0 summed_query_ms=0 slowest_queries=-',
    ])
  })

  it('never logs an event stream', async () => {
    const server = await serveLogged((_req, res) => {
      res.setHeader('content-type', 'text/event-stream')
      res.write('data: 1\n\n')
      server.clock.ms += 60_000
      res.end()
    })

    await get(server.server, '/things/1')
    await server.closed(1)

    expect(server.lines).toEqual([])
  })

  it('does not fail the request when logging fails', async () => {
    const failingListener = createSlowRequestLogListener(
      (_req, res) => res.end('ok'),
      () => '/things/:id',
      {
        thresholdMs: 0,
        log: () => {
          throw new Error('stdout closed')
        },
      },
    )
    const server = await serve(createRequestContextListener(failingListener))

    await expect(get(server.server, '/things/1')).resolves.toBe('ok')
    await server.closed(1)
  })

  it('logs the registered pattern and the database queries of an API request', async () => {
    const marker = crypto.randomUUID()
    app.route(`/slow-request-log-test/${marker}/:itemId`).get(async ctx => {
      await runSlowRequestLogTestQuery()
      ctx.json({ ok: true })
    })
    const lines: string[] = []
    const server = await serve(
      createApiRequestGuardedListener(app.callback(), {
        thresholdMs: 0,
        log: line => lines.push(line),
      }),
    )

    await get(server.server, `/slow-request-log-test/${marker}/private-item?q=private-query`)
    await server.closed(1)

    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain(`GET /slow-request-log-test/${marker}/:itemId status=200 `)
    expect(lines[0]).toContain('slowRequestLogTest:1x:')
    expect(lines[0]).not.toContain('private')
  })

  it('logs a constant route for an unknown path', async () => {
    const lines: string[] = []
    const server = await serve(
      createApiRequestGuardedListener(app.callback(), {
        thresholdMs: 0,
        log: line => lines.push(line),
      }),
    )

    await get(server.server, `/missing/${crypto.randomUUID()}`)
    await server.closed(1)

    expect(lines[0]).toMatch(/^\[slow-request\] GET unmatched status=404 /)
    expect(lines[0]).not.toContain('missing')
  })
})
