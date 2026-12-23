import { getContentFromHtml } from '@jongleberry/vurst-html'
import { sha256 } from '@modules/utils'
import onError from '@modules/on-error'
import type { CrawledRssFeedItem, RssFeedItemToUpsert } from './types.mts'

// Raise this when the conversion changes, so that every crawl converts its items again.
const CONVERSION_VERSION = 1

/**
 * Identifies everything an item's text is made from. An item with the same hash as its saved row
 * needs no conversion, so a crawl converts only new and changed items.
 */
export function rssFeedItemSourceHash(item: CrawledRssFeedItem): Buffer {
  return sha256(
    JSON.stringify([
      CONVERSION_VERSION,
      item.title ?? null,
      item.body_html ?? null,
      item.markdown ?? null,
      item.description ?? null,
      item.categories ?? null,
    ]),
  )
}

/** Replaces the crawled HTML with Markdown. HTML that cannot be converted leaves no body. */
export async function convertRssFeedItemBody({
  body_html: html,
  ...item
}: CrawledRssFeedItem): Promise<RssFeedItemToUpsert> {
  if (!html) return item
  try {
    const { content } = await getContentFromHtml(Buffer.from(html), {
      // A feed body is only the article. The default looks for a <main> or <article> inside it.
      contentSelectors: ['body'],
      escapeText: true,
    })
    return content ? { ...item, markdown: content } : item
  } catch (err) {
    onError(err instanceof Error ? err : new Error(String(err)))
    return item
  }
}
