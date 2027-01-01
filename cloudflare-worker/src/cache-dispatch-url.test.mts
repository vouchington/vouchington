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

  it.each([
    ['/posts?sort=new&x=1&topics=b&topics=a&q=cards', '/posts?q=cards&sort=new&topics=b&topics=a'],
    [
      '/api/v1/referral-links?user_id=u&x=1&referral_program_id=p&limit=100',
      '/api/v1/referral-links?limit=100&referral_program_id=p&user_id=u',
    ],
    ['/list/id?unread=1&tab=videos&after=c', '/list/id?after=c&tab=videos&unread=1'],
    [
      '/news?rss_item=id&reading=inline&hacker_news=1',
      '/news?hacker_news=1&reading=inline&rss_item=id',
    ],
    ['/email/unsubscribe?token=t&x=2', '/email/unsubscribe?token=t'],
    ['/api/v1/posts?topics[]=a&x[]=b&utm_source=x&_rsc=y&topics=a', '/api/v1/posts?topics=a'],
    [
      '/api/v1/localization?selectors=a&locales=fr&consumer=web',
      '/api/v1/localization?consumer=web&locales=fr&selectors=a',
    ],
  ])('keeps exact names and repeated value order for %s', (input, expected) => {
    expect(dispatch(input)).toBe(expected)
  })

  it('keeps the WebFinger resource', () => {
    expect(dispatch('/.well-known/webfinger?resource=acct:a@b.c')).toBe(
      '/.well-known/webfinger?resource=acct%3Aa%40b.c',
    )
  })
})
