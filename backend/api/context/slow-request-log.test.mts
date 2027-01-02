import { afterEach, describe, expect, it, vi } from 'vitest'
import { sendHttpRequest } from '@voucha/test-helpers/api/http-boundary'
import { closeServers, get, send, serve } from '@voucha/test-helpers/api/slow-request-log-server'
import { runSlowRequestLogTestQuery } from '@voucha/test-helpers/slow-request-log-query'
import {
  createRequestContextListener,
  recordRequestQueryTiming,
} from '@modules/utils/request-context'
import app, { createApiRequestGuardedListener } from '../app.mts'
import { createSlowRequestLogListener } from './slow-request-log.mts'

type Listener = Parameters<typeof createSlowRequestLogListener>[0]

async function serveLogged(handler: Listener, thresholdMs = 1000) {
  const records: Record<string, unknown>[] = []
  const clock = { ms: 0 }
  const server = await serve(
    createRequestContextListener(
      createSlowRequestLogListener(handler, req => (req.url ? '/things/:id' : undefined), {
        thresholdMs,
        now: () => clock.ms,
        log: (message, fields) => records.push({ message, ...fields }),
      }),
    ),
  )
  return { ...server, records, clock }
}

async function serveApp() {
  const records: Record<string, unknown>[] = []
  const log = (message: string, fields: object) => records.push({ message, ...fields })
  const listener = createApiRequestGuardedListener(app.callback(), { thresholdMs: 0, log })
  return { ...(await serve(listener)), records }
}

describe('slow request log', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    closeServers()
  })

  it('logs one record with the route pattern and aggregated queries', async () => {
    const server = await serveLogged((_req, res) => {
      recordRequestQueryTiming('listThings', 300)
      recordRequestQueryTiming('listThings', 200)
      recordRequestQueryTiming('loadViewer', 900)
      server.clock.ms += 1200
      res.end('ok')
    })

    await get(server.server, '/things/secret-id?cursor=secret-cursor')
    await server.closed(1)

    expect(server.records).toEqual([
      {
        message: 'Slow API request',
        event: 'slow_api_request',
        method: 'GET',
        route: '/things/:id',
        status: 200,
        client_aborted: false,
        total_ms: 1200,
        first_byte_ms: 1200,
        request_id: null,
        queries: 3,
        summed_query_ms: 1400,
        slowest_queries: [
          { name: 'loadViewer', count: 1, summed_ms: 900 },
          { name: 'listThings', count: 2, summed_ms: 500 },
        ],
      },
    ])
  })

  it.each([
    ['5f2c9a41-7d0e-4c62-9a6f-2f7b1c0d8e33', '5f2c9a41-7d0e-4c62-9a6f-2f7b1c0d8e33'],
    ['person@example.test', null],
  ])('logs the x-request-id %s as %s', async (header, requestId) => {
    const server = await serveLogged((_req, res) => res.end('ok'), 0)

    await sendHttpRequest(server.server, {
      method: 'GET',
      path: '/things/1',
      headers: { 'x-request-id': header },
    })
    await server.closed(1)

    expect(server.records[0]).toMatchObject({ request_id: requestId })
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

    expect(server.records[0]).toMatchObject({
      queries: 7,
      summed_query_ms: 28,
      slowest_queries: [7, 6, 5, 4, 3].map(ms => ({ name: `query${ms}`, count: 1, summed_ms: ms })),
    })
  })

  it('writes the record to stdout by default', async () => {
    vi.stubEnv('NODE_ENV', 'development')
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
      'Slow API request',
      expect.objectContaining({ route: '/things/:id', status: 200 }),
    )
  })

  it('logs nothing for a fast request', async () => {
    const server = await serveLogged((_req, res) => {
      server.clock.ms += 999
      res.end('ok')
    })

    await get(server.server, '/things/1')
    await server.closed(1)

    expect(server.records).toEqual([])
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

    expect(server.records).toEqual([
      expect.objectContaining({
        status: 200,
        total_ms: 2100,
        first_byte_ms: 100,
        queries: 1,
        summed_query_ms: 800,
        slowest_queries: [{ name: 'streamRows', count: 1, summed_ms: 800 }],
      }),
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

    expect(server.records.map(record => record.slowest_queries)).toEqual([
      [{ name: 'secondQuery', count: 1, summed_ms: 2 }],
      [{ name: 'firstQuery', count: 1, summed_ms: 1 }],
    ])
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

    expect(server.records).toEqual([
      expect.objectContaining({
        status: null,
        client_aborted: true,
        total_ms: 1500,
        first_byte_ms: null,
        queries: 0,
        slowest_queries: [],
      }),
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

    expect(server.records).toEqual([])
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
    const { server, records, closed } = await serveApp()

    await get(server, `/slow-request-log-test/${marker}/private-item?q=private-query`)
    await closed(1)

    expect(records).toHaveLength(1)
    expect(records[0]).toMatchObject({
      method: 'GET',
      route: `/slow-request-log-test/${marker}/:itemId`,
      status: 200,
      slowest_queries: [{ name: 'slowRequestLogTest', count: 1 }],
    })
    expect(JSON.stringify(records)).not.toContain('private')
  })

  it('logs a constant route for an unknown path', async () => {
    const { server, records, closed } = await serveApp()

    await get(server, `/missing/${crypto.randomUUID()}`)
    await closed(1)

    expect(records[0]).toMatchObject({ method: 'GET', route: 'unmatched', status: 404 })
    expect(JSON.stringify(records)).not.toContain('missing')
  })
})
