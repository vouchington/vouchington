import { describe, expect, it } from 'vitest'
import { RSS_FEED_PARAMS } from './rss-feed-params.mts'

describe('RSS_FEED_PARAMS', () => {
  // The Worker lowercases the request path and drops its trailing slash before the lookup.
  it('names each feed by the path form the Worker looks up', () => {
    const paths = Object.keys(RSS_FEED_PARAMS)

    expect(paths.filter(path => !/^\/rss\/[a-z-]+$/.test(path))).toEqual([])
  })
})
