import { describe, expect, it } from 'vitest'
import { getCacheDispatchUrl } from './cache-dispatch-url.mts'

const dispatch = (path: string) => {
  const url = getCacheDispatchUrl(new URL(path, 'https://voucha.ai'))
  return `${url.pathname}${url.search}`
}

describe('getCacheDispatchUrl', () => {
  it.each([
    '/favicon.ico',
    '/nodeinfo/2.0',
    '/.well-known/nodeinfo',
    '/.well-known/oauth-authorization-server',
    '/.well-known/oauth-protected-resource/api/v1/mcp',
    '/.well-known/oauth-protected-resource/api/v1/community-moderation/mcp',
    '/client-metadata.json',
  ])('drops every parameter from %s', path => {
    expect(dispatch(`${path}?a=1&a=2&b=3`)).toBe(path)
  })

  it.each([
    [
      '/rss/news?x=1&topics=a,b&sources=c&category_topic=d&apikey=k',
      '/rss/news?apikey=k&category_topic=d&sources=c&topics=a%2Cb',
    ],
    [
      '/rss/posts?x=1&topics=a&user=u&post_type=review&after=c&apikey=k',
      '/rss/posts?after=c&apikey=k&post_type=review&topics=a&user=u',
    ],
    ['/RSS/News/?x=1&topics=a', '/RSS/News/?topics=a'],
    ['/rss/%6eews?x=1&topics=a', '/rss/%6eews?topics=a'],
    ['/rss/%70osts?x=1&user=u&after=c', '/rss/%70osts?after=c&user=u'],
    ['/rss/%ff?x=1', '/rss/%ff'],
    ['/rss/unknown?x=1', '/rss/unknown'],
  ])('keeps only the parameters the feed reads: %s', (path, expected) => {
    expect(dispatch(path)).toBe(expected)
  })

  it('drops only marketing and RSC parameters elsewhere', () => {
    expect(dispatch('/api/v1/posts?z=1&utm_source=x&_rsc=y&a=2')).toBe('/api/v1/posts?a=2&z=1')
    expect(dispatch('/.well-known/webfinger?resource=acct:a@b.c')).toBe(
      '/.well-known/webfinger?resource=acct%3Aa%40b.c',
    )
  })
})
