import { parseFeedDocument } from '@vouchington/rss-parser'
import { describe, expect, it } from 'vitest'
import { discoverWebsubHub } from '../discover-hub.mts'

const FEED_URL = 'https://publisher.example/blog/feed.xml'

function rss(links = '') {
  return parseFeedDocument(
    Buffer.from(
      `<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>T</title>${links}<item><link>https://publisher.example/1</link><guid>1</guid><title>One</title></item></channel></rss>`,
    ),
  ).feed
}

function discover(linkHeader: string | null, feed = rss(), feedUrl = FEED_URL) {
  return discoverWebsubHub({ feedUrl, linkHeader, feed })
}

describe('discoverWebsubHub', () => {
  it('finds no hub in a feed that advertises none', () => {
    expect(discover(null)).toBeNull()
    expect(discover('<https://publisher.example/>; rel="canonical"')).toBeNull()
  })

  it('reads hub and self from the Link header before the feed body', () => {
    const feed = rss(
      '<atom:link rel="hub" href="https://body-hub.example/"/><atom:link rel="self" href="https://publisher.example/body"/>',
    )
    expect(
      discover(
        '<https://hub.example/>; rel="hub", <https://publisher.example/topic?a=1,2>; type="x"; rel=self',
        feed,
      ),
    ).toEqual({ hubUrl: 'https://hub.example/', topicUrl: 'https://publisher.example/topic?a=1,2' })
  })

  it('pairs a header hub with the self link of the body, or else with the fetched URL', () => {
    const header = '<https://hub.example/>; rel="hub"'
    expect(
      discover(header, rss('<atom:link rel="self" href="https://publisher.example/self"/>')),
    ).toEqual({ hubUrl: 'https://hub.example/', topicUrl: 'https://publisher.example/self' })
    expect(discover(header)).toEqual({ hubUrl: 'https://hub.example/', topicUrl: FEED_URL })
  })

  it.each([
    [
      'RSS',
      rss(
        '<atom:link rel="self" href="https://publisher.example"/><atom:link rel="hub" href="https://hub.example/"/>',
      ),
    ],
    [
      'Atom',
      parseFeedDocument(
        Buffer.from(
          '<feed xmlns="http://www.w3.org/2005/Atom"><title>T</title><id>x</id><updated>2026-01-01T00:00:00Z</updated><link rel="self" href="https://publisher.example"/><link rel="hub" href="https://hub.example/"/></feed>',
        ),
      ).feed,
    ],
    [
      'JSON Feed',
      parseFeedDocument(
        Buffer.from(
          JSON.stringify({
            version: 'https://jsonfeed.org/version/1.1',
            title: 'T',
            feed_url: 'https://publisher.example',
            hubs: [
              { type: 'rssCloud', url: 'https://cloud.example/' },
              { type: 'WebSub', url: 'https://hub.example/' },
            ],
            items: [],
          }),
        ),
      ).feed,
    ],
  ])('reads %s links and keeps the topic as the publisher wrote it', (_format, feed) => {
    expect(discover(null, feed)).toEqual({
      hubUrl: 'https://hub.example/',
      topicUrl: 'https://publisher.example',
    })
  })

  it('asks a plain http hub over https and rejects hubs that cannot keep the secret', () => {
    expect(discover('<http://hub.example/>; rel="hub"')?.hubUrl).toBe('https://hub.example/')
    const unusable = [
      'http://hub.example:8080/',
      'ftp://hub.example/',
      'https://user:pass@hub.example/',
      `https://hub.example/${'a'.repeat(2048)}`,
    ]
    expect(unusable.filter(href => discover(`<${href}>; rel="hub"`) !== null)).toEqual([])
  })

  it('knows the hub for YouTube channel feeds, which advertise none', () => {
    const feedUrl = 'https://www.youtube.com/feeds/videos.xml?channel_id=UCabc_123'
    expect(discover(null, rss(), feedUrl)).toEqual({
      hubUrl: 'https://pubsubhubbub.appspot.com/subscribe',
      topicUrl: 'https://www.youtube.com/xml/feeds/videos.xml?channel_id=UCabc_123',
    })
    expect(
      discover(null, rss(), 'https://www.youtube.com/feeds/videos.xml?playlist_id=PLabc'),
    ).toBeNull()
  })
})
