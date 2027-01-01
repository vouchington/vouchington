import type { ParsedFeed } from '@vouchington/rss-parser'
import { getYouTubeFeedChannelId } from '../youtube-channel-url.mts'

const MAX_URL_LENGTH = 2048
const MAX_LINK_HEADER_LENGTH = 8192

export type WebsubHub = { hubUrl: string; topicUrl: string }
type Link = { href: string; rels: string[] }

/**
 * Finds the WebSub hub for a fetched feed. Links in the `Link` header win over links in the feed
 * body, as the specification requires. YouTube feeds support WebSub without advertising it.
 */
export function discoverWebsubHub(input: {
  feedUrl: string
  linkHeader: string | null
  feed: ParsedFeed
}): WebsubHub | null {
  const channelId = getYouTubeFeedChannelId(input.feedUrl)
  if (channelId) {
    return {
      hubUrl: 'https://pubsubhubbub.appspot.com/subscribe',
      topicUrl: `https://www.youtube.com/xml/feeds/videos.xml?channel_id=${channelId}`,
    }
  }

  const headerLinks = parseLinkHeader(input.linkHeader)
  const bodyLinks = getFeedLinks(input.feed)
  const links = headerLinks.some(link => link.rels.includes('hub')) ? headerLinks : bodyLinks
  const hubHref = links.find(link => link.rels.includes('hub'))?.href
  if (!hubHref) return null
  // A hub in the header is often paired with a self link that is only in the body.
  const selfHref = [...links, ...bodyLinks].find(link => link.rels.includes('self'))?.href

  const hubUrl = resolveHubUrl(hubHref, input.feedUrl)
  const topicUrl = selfHref ? resolveTopicUrl(selfHref, input.feedUrl) : input.feedUrl
  if (!hubUrl || !topicUrl || topicUrl.length > MAX_URL_LENGTH) return null
  return { hubUrl, topicUrl }
}

function parseLinkHeader(header: string | null): Link[] {
  if (!header || header.length > MAX_LINK_HEADER_LENGTH) return []
  return Array.from(header.matchAll(/<([^<>]*)>([^<]*)/g), ([, href, parameters]) => {
    const rel = /;\s*rel\s*=\s*(?:"([^"]*)"|([^\s;,"]+))/i.exec(parameters!)
    return { href: href!, rels: splitRels(rel?.[1] ?? rel?.[2]) }
  })
}

function getFeedLinks(feed: ParsedFeed): Link[] {
  const source = feed as {
    links?: unknown
    atom?: { links?: unknown }
    feed_url?: unknown
    hubs?: unknown
  }
  const links = [...asRecords(source.links), ...asRecords(source.atom?.links)].flatMap(
    ({ href, rel }) => (typeof href === 'string' ? [{ href, rels: splitRels(rel) }] : []),
  )
  for (const { type, url } of asRecords(source.hubs)) {
    if (typeof url === 'string' && typeof type === 'string' && type.toLowerCase() === 'websub') {
      links.push({ href: url, rels: ['hub'] })
    }
  }
  if (typeof source.feed_url === 'string') links.push({ href: source.feed_url, rels: ['self'] })
  return links
}

function asRecords(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return []
  return value.filter(
    (item: unknown): item is Record<string, unknown> => typeof item === 'object' && item !== null,
  )
}

function splitRels(rel: unknown): string[] {
  return typeof rel === 'string' ? rel.toLowerCase().split(/\s+/).filter(Boolean) : []
}

// The request carries the shared secret, so an http hub is asked over https or not at all.
function resolveHubUrl(href: string, baseUrl: string): string | null {
  if (!URL.canParse(href.trim(), baseUrl)) return null
  const url = new URL(href.trim(), baseUrl)
  if (url.protocol === 'http:' && url.port === '') url.protocol = 'https:'
  if (url.protocol !== 'https:' || url.username || url.password) return null
  url.hash = ''
  return url.href.length <= MAX_URL_LENGTH ? url.href : null
}

// The hub compares topics as strings, so an absolute URL stays exactly as the publisher wrote it.
function resolveTopicUrl(href: string, baseUrl: string): string | null {
  const topic = href.trim()
  if (!URL.canParse(topic, baseUrl)) return null
  const { protocol, href: resolved } = new URL(topic, baseUrl)
  if (protocol !== 'https:' && protocol !== 'http:') return null
  return URL.canParse(topic) ? topic : resolved
}
