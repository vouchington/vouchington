import http from 'node:http'
import { describe, expect, it } from 'vitest'
import { WebIntegrationClient } from '../../helpers/client.mts'
import { listenOnFetchSafeLoopback } from '@vouchington/utils/fetch-ports'

function closeServer(server: http.Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close(error => (error ? reject(error) : resolve()))
  })
}

describe('WebIntegrationClient response retry', () => {
  it('retries a missing request-id response and returns the accepted response unchanged', async () => {
    let requestCount = 0
    const server = http.createServer((_request, response) => {
      requestCount++
      if (requestCount === 1) {
        response.end('restart banner')
        return
      }
      response.writeHead(200, { 'x-request-id': 'request-123' })
      response.end('final response')
    })
    const origin = await listenOnFetchSafeLoopback(server)

    try {
      const client = new WebIntegrationClient(origin, 'https://trace.example', '')
      const response = await client.request('/retry')

      expect(requestCount).toBe(2)
      expect(response.url).toBe(`${origin}/retry`)
      expect(await response.text()).toBe('final response')
    } finally {
      await closeServer(server)
    }
  })

  it('follows relative Worker redirects while preserving explicit manual requests', async () => {
    const visits: string[] = []
    const cookies: (string | undefined)[] = []
    const server = http.createServer((request, response) => {
      visits.push(request.url ?? '')
      cookies.push(request.headers.cookie)
      response.setHeader('x-request-id', 'request-redirect')
      if (request.url === '/topic/start') {
        response.writeHead(308, { location: 'final?loaded=1' })
      }
      response.end()
    })
    const origin = await listenOnFetchSafeLoopback(server)
    try {
      const client = new WebIntegrationClient(origin, 'https://trace.example', '')
      client.setCookie('st', 'test-session')
      const redirect = await client.request('/topic/start', { redirect: 'manual' })
      expect(redirect.status).toBe(308)
      const page = await client.request('/topic/start')
      expect(page.url).toBe(`${origin}/topic/final?loaded=1`)
      expect(cookies).toEqual(['st=test-session', 'st=test-session', 'st=test-session'])
      expect(visits).toEqual(['/topic/start', '/topic/start', '/topic/final?loaded=1'])
    } finally {
      await closeServer(server)
    }
  })

  it('stops redirects before sending credentials to another origin', async () => {
    let otherVisits = 0
    const other = http.createServer((_request, response) => {
      otherVisits++
      response.writeHead(200, { 'x-request-id': 'unexpected' })
      response.end()
    })
    const otherOrigin = await listenOnFetchSafeLoopback(other)
    const server = http.createServer((_request, response) => {
      response.writeHead(302, { 'x-request-id': 'request-redirect', location: otherOrigin })
      response.end()
    })
    try {
      const origin = await listenOnFetchSafeLoopback(server)
      const client = new WebIntegrationClient(origin, 'https://trace.example', '')
      client.setCookie('st', 'test-session')
      await expect(client.request('/redirect')).rejects.toThrow('outside the Worker origin')
      expect(otherVisits).toBe(0)
    } finally {
      await Promise.all([closeServer(server), closeServer(other)])
    }
  })

  it('limits a Worker redirect loop to twenty hops', async () => {
    let visits = 0
    const server = http.createServer((_request, response) => {
      visits++
      response.writeHead(307, { 'x-request-id': 'request-loop', location: '/loop' })
      response.end()
    })
    const origin = await listenOnFetchSafeLoopback(server)
    try {
      const client = new WebIntegrationClient(origin, 'https://trace.example', '')
      await expect(client.request('/loop', { method: 'HEAD' })).rejects.toThrow(
        'Too many Worker redirects',
      )
      expect(visits).toBe(21)
    } finally {
      await closeServer(server)
    }
  })
})
