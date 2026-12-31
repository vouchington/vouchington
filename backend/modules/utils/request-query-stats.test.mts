import { describe, expect, it } from 'vitest'
import {
  recordRequestQueryTiming,
  runWithRequestContext,
  startRequestQueryStats,
} from './request-context.mts'
import {
  addRequestQueryTiming,
  MAX_REQUEST_QUERY_ANNOTATIONS,
  OVERFLOW_QUERY_ANNOTATION,
  type RequestQueryStats,
} from './request-query-stats.mts'

describe('request query stats', () => {
  it('sums count and duration by annotation', () => {
    const stats: RequestQueryStats = new Map()
    addRequestQueryTiming(stats, 'listItems', 10)
    addRequestQueryTiming(stats, 'listItems', 5)
    addRequestQueryTiming(stats, null, 1)

    expect(Object.fromEntries(stats)).toEqual({
      listItems: { count: 2, summedMs: 15 },
      unannotated: { count: 1, summedMs: 1 },
    })
  })

  it('sums the names past the cap together', () => {
    const stats: RequestQueryStats = new Map()
    for (let index = 0; index < MAX_REQUEST_QUERY_ANNOTATIONS + 3; index += 1) {
      addRequestQueryTiming(stats, `query${index}`, 1)
    }

    expect(stats.size).toBe(MAX_REQUEST_QUERY_ANNOTATIONS + 1)
    expect(stats.get(OVERFLOW_QUERY_ANNOTATION)).toEqual({ count: 3, summedMs: 3 })
  })

  it('counts queries of a nested request store towards the request', () => {
    runWithRequestContext(() => {
      const stats = startRequestQueryStats()
      runWithRequestContext(() => recordRequestQueryTiming('toolQuery', 4))
      expect(stats?.get('toolQuery')).toEqual({ count: 1, summedMs: 4 })
    })
  })

  it('collects nothing outside a request', () => {
    recordRequestQueryTiming('workerQuery', 4)
    expect(startRequestQueryStats()).toBeUndefined()
  })
})
