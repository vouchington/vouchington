import { once } from 'node:events'
import { createServer } from 'node:http'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { sendHttpRequest } from '@voucha/test-helpers/api/http-boundary'
import {
  createRequestContextListener,
  recordRequestQueryTiming,
} from '@modules/utils/request-context'
import { createSlowRequestLogListener } from './slow-request-log.mts'

/** Sends one request through the API's timing listener and returns its Server-Timing header. */
async function readServerTiming() {
  const clock = { ms: 0 }
  const listener = createSlowRequestLogListener(
    (_req, res) => {
      recordRequestQueryTiming('listThings', 300)
      recordRequestQueryTiming('loadViewer', 900)
      clock.ms += 1000
      res.end('ok')
    },
    () => '/things/:id',
    { now: () => clock.ms, log: () => {} },
  )
  const server = createServer(createRequestContextListener(listener))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const response = await sendHttpRequest(server, { method: 'GET', path: '/things/1' })
    return response.headers['server-timing']
  } finally {
    server.closeAllConnections()
    server.close()
  }
}

describe('Server-Timing', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('carries time to first byte and summed database time outside production', async () => {
    vi.stubEnv('ENVIRONMENT', 'staging')

    await expect(readServerTiming()).resolves.toBe(
      'ttfb;dur=1000.0, db;dur=1200.0;desc="db summed, queries=2"',
    )
  })

  it('is absent in production', async () => {
    vi.stubEnv('ENVIRONMENT', 'production')

    await expect(readServerTiming()).resolves.toBeUndefined()
  })
})
