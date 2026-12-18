import { describe, expect, it } from 'vitest'
import {
  findDuplicateApiRequests,
  PageLoadApiRequests,
  recordApiRequest,
  type RecordedApiRequest,
} from '../route-sweep/duplicate-api-requests.mts'

const ORIGIN = 'https://localhost:8787'

describe('duplicate API request detection', () => {
  it('records only same-origin /api/ requests, keeping the query', () => {
    const buffer: RecordedApiRequest[] = []
    recordApiRequest(buffer, ORIGIN, 'GET', `${ORIGIN}/api/v1/content-limits?x=1`)
    recordApiRequest(buffer, ORIGIN, 'GET', `${ORIGIN}/_next/static/chunk.js`)
    recordApiRequest(buffer, ORIGIN, 'GET', 'https://other.example/api/v1/content-limits')
    expect(buffer).toStrictEqual([{ method: 'GET', url: '/api/v1/content-limits?x=1' }])
  })

  it('reports a method and URL requested more than once, with its count', () => {
    const requests = [
      ...Array.from({ length: 20 }, () => ({ method: 'GET', url: '/api/v1/content-limits' })),
      { method: 'GET', url: '/api/v1/hacker-news-config' },
    ]
    expect(findDuplicateApiRequests(requests, {})).toStrictEqual(['GET /api/v1/content-limits ×20'])
  })

  it('treats a different query or method as a different request', () => {
    const requests = [
      { method: 'GET', url: '/api/v1/posts?cursor=a' },
      { method: 'GET', url: '/api/v1/posts?cursor=b' },
      { method: 'GET', url: '/api/v1/posts' },
      { method: 'POST', url: '/api/v1/posts' },
    ]
    expect(findDuplicateApiRequests(requests, {})).toStrictEqual([])
  })

  it('skips an allow-listed endpoint whatever its query', () => {
    const requests = [
      { method: 'GET', url: '/api/v1/poll?since=1' },
      { method: 'GET', url: '/api/v1/poll?since=1' },
    ]
    expect(findDuplicateApiRequests(requests, { '/api/v1/poll': 'polls every 5s' })).toStrictEqual(
      [],
    )
  })

  it('counts only requests made between start and stop, and starts empty on each load', () => {
    const load = new PageLoadApiRequests(ORIGIN)
    load.record('GET', `${ORIGIN}/api/v1/before-start`)
    load.start()
    load.record('GET', `${ORIGIN}/api/v1/content-limits`)
    load.record('GET', `${ORIGIN}/api/v1/content-limits`)
    expect(load.stop()).toStrictEqual(['GET /api/v1/content-limits ×2'])
    load.record('GET', `${ORIGIN}/api/v1/content-limits`)
    load.start()
    load.record('GET', `${ORIGIN}/api/v1/content-limits`)
    expect(load.stop()).toStrictEqual([])
  })
})
