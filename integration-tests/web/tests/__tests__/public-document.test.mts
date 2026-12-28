import { describe, expect, it } from 'vitest'
import { expectNoServerErrors } from '../../helpers/assertions.mts'
import { WebIntegrationClient } from '../../helpers/client.mts'
import { PLAYWRIGHT_CHROME_UA } from '../../helpers/constants.mts'

describe('public document fills', () => {
  const workerOrigin = process.env.WEB_INTEGRATION_WORKER_ORIGIN
  const traceOrigin = process.env.WEB_INTEGRATION_TRACE_ORIGIN
  const artifactsDir = process.env.WEB_INTEGRATION_ARTIFACTS_DIR
  if (!workerOrigin || !traceOrigin || !artifactsDir) {
    throw new Error('Web integration environment is not configured')
  }

  it.each(['/explore', '/plans'])('confirms %s without duplicating page reads', async path => {
    const client = new WebIntegrationClient(workerOrigin, traceOrigin, artifactsDir)
    // Local Wrangler always runs the origin entrypoint, including on repeat visits.
    for (const visit of ['initial', 'repeat']) {
      const response = await client.request(path, { userAgent: PLAYWRIGHT_CHROME_UA })
      expect(response.status).toBe(200)
      expect(response.headers.get('x-voucha-cache')).toBe('DISPATCHED')
      expect(response.headers.has('x-voucha-public-document')).toBe(false)
      expect(response.headers.get('cache-control')).toContain('no-store')
      const body = await response.text()
      expect(body.startsWith('<!DOCTYPE html><html data-voucha-public-document="1" ')).toBe(true)
      const traces = await client.getTraceRequests(response.headers.get('x-request-id'))
      expectNoServerErrors(traces, `${path} ${visit}`)
      const paths = traces.map(trace => trace.path.split('?')[0])
      expect(paths.filter(route => route === '/api/v1/memberships/plans')).toHaveLength(
        path === '/plans' ? 1 : 0,
      )
    }
  })
})
