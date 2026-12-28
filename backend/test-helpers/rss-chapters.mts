import { createHash, randomUUID } from 'node:crypto'
import { createTestUrlWithHostname, insertTestRssFeedItem } from './index.mts'
import { createTestRssFeed } from './rss-feed-create.mts'

export const CHAPTERS_URL = 'https://chapters.example.com/episode.json'

export async function createChapterItemFactory() {
  const feedId = (await createTestRssFeed({})).id
  const urlId = await createTestUrlWithHostname()
  return async function makeItem(itemOverrides: Record<string, unknown>): Promise<string> {
    const random = randomUUID()
    const itemData = {
      link: 'https://example.com/episode',
      guid: random,
      title: 'Episode',
      ...itemOverrides,
    }
    return insertTestRssFeedItem({
      rssFeedId: feedId,
      urlId,
      guid: `chapters-fetch-${random}`,
      itemData,
      contentSha256: createHash('sha256').update(JSON.stringify(itemData)).digest(),
    })
  }
}

export function jsonResponse(body: unknown, url = CHAPTERS_URL): Response {
  return withUrl(new Response(JSON.stringify(body)), url)
}

export function withUrl(response: Response, url: string): Response {
  Object.defineProperty(response, 'url', { value: url })
  return response
}
