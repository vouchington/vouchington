import { describe, expect, it } from 'vitest'
import { buildRssXml, type RssChannel, type RssItem } from './xml-builder.mts'

// Pins the full buildRssXml() output byte-for-byte rather than with `toContain` fragments: element
// order, CDATA wrapping and which metadata tags appear are part of the contract, and no other test
// in this package would catch a structural regression in the generated document.
const channel: RssChannel = {
  title: 'Latest Posts',
  link: 'https://example.com',
  description: 'Recent posts & updates',
  lastBuildDate: new Date('2024-01-15T10:30:00.000Z'),
}

const items: RssItem[] = [
  {
    title: 'First Post & <Title>',
    link: 'https://example.com/post/first-post',
    description: '<p>Body with <strong>HTML</strong> &amp; entities</p>',
    pubDate: new Date('2024-01-14T08:00:00.000Z'),
    guid: 'post-guid-1',
    categories: ['Tech', 'News & Views'],
  },
  {
    title: 'Second post, plain',
    link: 'https://example.com/post/second-post?utm_source=rss&ref=x',
    description: 'Plain text body with no special characters at all here',
    pubDate: new Date('2024-01-13T08:00:00.000Z'),
    guid: 'post-guid-2',
    categories: [],
  },
]

describe('buildRssXml', () => {
  it('emits an Atom next link for an empty page and omits it when exhausted', () => {
    const nextLink = 'https://example.com/rss/posts?user=alice&after=opaque%2Bcursor'
    const xml = buildRssXml({ ...channel, nextLink }, [])
    expect(xml).toContain('xmlns:atom="http://www.w3.org/2005/Atom"')
    expect(xml).toMatch(/<atom:link\b[^>]*rel="next"/)
    expect(xml).toContain('user=alice&amp;after=opaque%2Bcursor')
    expect(xml).not.toContain('<item>')
    expect(buildRssXml(channel, [])).not.toContain('<atom:link')
  })

  it('round-trips a guid and link containing "&" to their exact original string', () => {
    // Regression test for the CDATA_WHITESPACE_REGEX collapse. news-feed guids/links are
    // external article URLs and routinely carry query strings with `&` (utm params, etc.),
    // which trips feedsmith's CDATA-wrap condition on both <guid> and <link>. Without the
    // collapse, format:true would place the wrapped value on its own indented line, and a
    // guid read back with injected whitespace would not match the original URL — a subscriber-
    // visible identity change for every affected item. Both fields must render as a single
    // inline CDATA section whose content is byte-identical to the input.
    const url = 'https://external.example.com/article?utm_source=rss&ref=abc'
    const xml = buildRssXml(
      { title: 'News', link: 'https://example.com', description: 'News feed' },
      [{ title: 'Article', link: url, description: 'plain', guid: url }],
    )

    expect(xml).toContain(`<link><![CDATA[${url}]]></link>`)
    expect(xml).toContain(`<guid isPermaLink="false"><![CDATA[${url}]]></guid>`)
  })

  it('pins the full generated RSS document', () => {
    expect(buildRssXml(channel, items)).toBe(
      [
        '<?xml version="1.0" encoding="utf-8"?>',
        '<rss version="2.0">',
        '  <channel>',
        '    <title>Latest Posts</title>',
        '    <link>https://example.com</link>',
        '    <description><![CDATA[Recent posts & updates]]></description>',
        '    <language>en</language>',
        '    <lastBuildDate>Mon, 15 Jan 2024 10:30:00 GMT</lastBuildDate>',
        '    <item>',
        '      <title><![CDATA[First Post & <Title>]]></title>',
        '      <link>https://example.com/post/first-post</link>',
        '      <description><![CDATA[<p>Body with <strong>HTML</strong> &amp; entities</p>]]></description>',
        '      <category>Tech</category>',
        '      <category><![CDATA[News & Views]]></category>',
        '      <guid isPermaLink="false">post-guid-1</guid>',
        '      <pubDate>Sun, 14 Jan 2024 08:00:00 GMT</pubDate>',
        '    </item>',
        '    <item>',
        '      <title>Second post, plain</title>',
        '      <link><![CDATA[https://example.com/post/second-post?utm_source=rss&ref=x]]></link>',
        '      <description>Plain text body with no special characters at all here</description>',
        '      <guid isPermaLink="false">post-guid-2</guid>',
        '      <pubDate>Sat, 13 Jan 2024 08:00:00 GMT</pubDate>',
        '    </item>',
        '  </channel>',
        '</rss>',
        '',
      ].join('\n'),
    )
  })
})
