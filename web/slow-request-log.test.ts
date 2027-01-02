// @vitest-environment node
import { createServer, get, Server, type IncomingMessage, type ServerResponse } from 'node:http'
import { performance } from 'node:perf_hooks'
import { connect, type AddressInfo } from 'node:net'
import { addRequestMeta, type NextIncomingMessage } from 'next/dist/server/request-meta'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LogFields } from '@ts-shared/utils/logger'
import { fetchWithoutPrivateWorkerHeaders } from './lib/api/server/request-headers'
import { timedApiFetch } from './lib/api/server/api-call-timing'
import {
  DEFAULT_SLOW_PAGE_THRESHOLD_MS,
  logSlowPageRequests,
  slowPageThresholdFromEnv,
} from './slow-request-log'

const REQUEST_ID = '0b4b0f5e-6a35-4f0a-9d43-1a4a4f6d2c11'

type Clock = { ms: number }
type Handler = (req: IncomingMessage, res: ServerResponse, clock: Clock) => unknown

const originalEmit = Server.prototype.emit
const servers: Server[] = []

async function serve(handler: Handler, thresholdMs = 0) {
  const clock: Clock = { ms: 0 }
  const records: LogFields[] = []
  logSlowPageRequests({
    thresholdMs,
    now: () => clock.ms,
    log: (_message, fields) => records.push(fields),
  })
  const server = createServer((req, res) => {
    void handler(req, res, clock)
  })
  servers.push(server)
  await new Promise<void>(resolve => {
    server.listen(0, '127.0.0.1', resolve)
  })
  return { port: (server.address() as AddressInfo).port, records, clock }
}

function request(
  port: number,
  path: string,
  headers: Record<string, string> = {},
): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    get({ host: '127.0.0.1', port, path, headers, agent: false }, response => {
      response.resume()
      response.once('end', () => resolve(response))
    }).once('error', reject)
  })
}

function matchRoute(req: IncomingMessage, pathname: string, kind = 'APP_PAGE'): void {
  addRequestMeta(req as NextIncomingMessage, 'match', {
    definition: { pathname, kind },
    params: undefined,
  } as never)
}

describe('logSlowPageRequests', () => {
  beforeEach(() => {
    vi.stubEnv('ENVIRONMENT', 'staging')
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(async () => new Response(null)),
    )
  })

  afterEach(async () => {
    Server.prototype.emit = originalEmit
    await Promise.all(
      servers.splice(0).map(server => {
        server.closeAllConnections()
        return new Promise(resolve => {
          server.close(resolve)
        })
      }),
    )
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('keeps the API calls of concurrent requests apart', async () => {
    const bothStarted = Promise.withResolvers<void>()
    let started = 0
    const { port, records } = await serve(async (req, res) => {
      started += 1
      if (started === 2) bothStarted.resolve()
      await bothStarted.promise
      const isFirst = req.url === '/first'
      matchRoute(req, isFirst ? '/first' : '/second')
      await timedApiFetch(`http://api.test/api/v1/${isFirst ? 'posts' : 'topics'}/1`)
      if (isFirst) await fetchWithoutPrivateWorkerHeaders('http://api.test/api/v1/users/1')
      res.end('ok')
    })

    await Promise.all([request(port, '/first'), request(port, '/second')])

    const calls = Object.fromEntries(
      records.map(record => [
        record.route,
        (record.slowest_api_calls as { route: string }[]).map(call => call.route).toSorted(),
      ]),
    )
    expect(calls).toStrictEqual({
      '/first': ['/api/v1/posts', '/api/v1/users'],
      '/second': ['/api/v1/topics'],
    })
  })

  it('logs only the requests that took at least the threshold', async () => {
    const { port, records } = await serve((req, res, clock) => {
      matchRoute(req, req.url!)
      clock.ms += req.url === '/slow' ? 500 : 499
      res.end('ok')
    }, 500)

    await request(port, '/fast')
    await request(port, '/slow')

    expect(records).toStrictEqual([
      {
        event: 'slow_web_request',
        method: 'GET',
        route: '/slow',
        status: 200,
        client_aborted: false,
        total_ms: 500,
        first_byte_ms: 500,
        request_id: null,
        api_calls: 0,
        summed_api_ms: 0,
        slowest_api_calls: [],
      },
    ])
  })

  it('records the route pattern and API families without paths, queries or cookies', async () => {
    const { port, records } = await serve(async (req, res) => {
      matchRoute(req, '/topics/[id]')
      await timedApiFetch('http://api.test/api/v1/posts/secret-post?token=secret-token', {
        method: 'HEAD',
      })
      await timedApiFetch('http://api.test/secret/path')
      // Not a URL on its own: the call still resolves and is only named `other`.
      await timedApiFetch('/secret-relative')
      res.end('ok')
    })
    // API calls are timed by this clock, so a stalled worker cannot change their times or order.
    vi.spyOn(performance, 'now').mockReturnValue(0)

    await request(port, '/topics/secret-slug?q=secret-query', {
      cookie: 'session=secret-cookie',
      'x-request-id': REQUEST_ID,
    })

    expect(records).toStrictEqual([
      expect.objectContaining({
        route: '/topics/[id]',
        request_id: REQUEST_ID,
        api_calls: 3,
        slowest_api_calls: [
          { method: 'HEAD', route: '/api/v1/posts', ms: 0 },
          { method: 'GET', route: 'other', ms: 0 },
          { method: 'GET', route: 'other', ms: 0 },
        ],
      }),
    ])
    expect(JSON.stringify(records)).not.toContain('secret')
  })

  it('does not log a request ID that is not a UUID', async () => {
    const { port, records } = await serve((_req, res) => res.end('ok'))

    await request(port, '/nowhere', { 'x-request-id': 'free text' })

    expect(records).toStrictEqual([
      expect.objectContaining({ route: 'unmatched', request_id: null }),
    ])
  })

  it('counts every API call and lists only the ten slowest', async () => {
    const { port, records } = await serve(async (_req, res) => {
      await Promise.all(
        Array.from({ length: 12 }, () => timedApiFetch('http://api.test/api/v1/posts/1')),
      )
      res.end('ok')
    })

    await request(port, '/many')

    expect(records[0]!.api_calls).toBe(12)
    expect(records[0]!.slowest_api_calls).toHaveLength(10)
  })

  it('adds Server-Timing to a page response outside production', async () => {
    const { port } = await serve(async (_req, res, clock) => {
      await timedApiFetch('http://api.test/api/v1/posts/1')
      clock.ms += 12
      res.writeHead(200).end('ok')
    })

    const response = await request(port, '/page')

    expect(response.headers['server-timing']).toMatch(
      /^web;dur=12\.0, api;dur=\d+\.\d;desc="1 calls, summed"$/u,
    )
  })

  it('adds no Server-Timing in production and still logs', async () => {
    vi.stubEnv('ENVIRONMENT', 'production')
    const { port, records } = await serve((_req, res) => res.end('ok'))

    const response = await request(port, '/page')

    expect(response.headers['server-timing']).toBeUndefined()
    expect(records).toHaveLength(1)
  })

  it('logs a request the client aborted', async () => {
    const received = Promise.withResolvers<void>()
    const closed = Promise.withResolvers<void>()
    const { port, records, clock } = await serve((_req, res) => {
      res.once('close', () => closed.resolve())
      received.resolve()
    })
    const socket = connect(port, '127.0.0.1', () => {
      socket.write('GET /never HTTP/1.1\r\nHost: localhost\r\n\r\n')
    })

    await received.promise
    clock.ms += 3000
    socket.destroy()
    await closed.promise

    expect(records).toStrictEqual([
      expect.objectContaining({
        status: null,
        client_aborted: true,
        total_ms: 3000,
        first_byte_ms: null,
      }),
    ])
  })

  it('leaves out static assets, route handlers and event streams', async () => {
    const { port, records } = await serve((req, res) => {
      if (req.url === '/api/health') matchRoute(req, '/api/health', 'APP_ROUTE')
      if (req.url === '/stream') res.setHeader('content-type', 'text/event-stream')
      res.end('ok')
    })

    const responses = await Promise.all(
      ['/_next/static/chunk.js', '/api/health', '/stream'].map(path => request(port, path)),
    )

    expect(records).toStrictEqual([])
    expect(responses.map(response => response.headers['server-timing'])).toStrictEqual([
      undefined,
      undefined,
      undefined,
    ])
  })
})

describe('slowPageThresholdFromEnv', () => {
  it.each([
    ['0', 0],
    [' 250 ', 250],
    [undefined, DEFAULT_SLOW_PAGE_THRESHOLD_MS],
    ['', DEFAULT_SLOW_PAGE_THRESHOLD_MS],
    ['PLACEHOLDER', DEFAULT_SLOW_PAGE_THRESHOLD_MS],
    ['-1', DEFAULT_SLOW_PAGE_THRESHOLD_MS],
  ])('reads %j as %d', (value, expected) => {
    expect(slowPageThresholdFromEnv({ SLOW_WEB_REQUEST_THRESHOLD_MS: value })).toBe(expected)
  })
})
