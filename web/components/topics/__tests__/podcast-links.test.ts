import { describe, expect, it } from 'vitest'
import { podcastAddress, podcastApps } from '../podcast-links'

const address = 'https://example.org/show.xml?a=b%20c&lang=en'
const feed = {
  feed_type: 'podcast' as const,
  is_enabled: true,
  is_discoverable: true,
  rss_feed_url: { id: 'feed', url: address },
}

describe('podcast links', () => {
  it('keeps the query in the show address for both iOS apps', () => {
    expect(podcastAddress(feed)).toBe(address)
    expect(podcastApps(address, true)).toEqual([
      {
        name: 'Overcast',
        href: 'overcast://x-callback-url/add?url=https%3A%2F%2Fexample.org%2Fshow.xml%3Fa%3Db%2520c%26lang%3Den',
      },
      { name: 'Pocket Casts', href: 'pktc://subscribe/example.org/show.xml?a=b%20c&lang=en' },
    ])
    expect(podcastApps(address, false)).toEqual([])
  })

  it('hides disabled, undiscoverable and non-podcast sources', () => {
    expect(podcastAddress({ ...feed, is_enabled: false })).toBeNull()
    expect(podcastAddress({ ...feed, is_discoverable: false })).toBeNull()
    expect(podcastAddress({ ...feed, feed_type: 'article' })).toBeNull()
  })

  it.each(['https://user@example.org', 'https://:pass@example.org', 'file:///feed', 'invalid'])(
    'hides unsafe feed %s',
    url => {
      expect(podcastAddress({ ...feed, rss_feed_url: { id: 'feed', url } })).toBeNull()
    },
  )
})
