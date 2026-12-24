import type { CrawledRssFeedItem } from '@services/rss-feed-items/types'
import {
  feedTextValue,
  itemContentEncoded,
  itemJsonContentHtml,
  itemJsonContentText,
} from '@services/rss-feed-items/clean-helpers'
import { extractFirstImageSrc } from '@services/rss-feed-items/media-classify'
import { extractMediaDescription } from '@services/rss-feed-items/media-community'
import { hasVisibleRssText, visibleRssText } from '@modules/utils'
import { escapeHtml } from '@ts-shared/utils/html'

export type RssFeedItemContentFields = Pick<CrawledRssFeedItem, 'body_html' | 'description'>

/**
 * Takes the body and the description each from the first field with something to show, in a fixed
 * order. A field over `maxBytes` is skipped, so the item falls back to its other text: half of an
 * HTML document is not valid HTML.
 */
export function readContentFields(
  item: Record<string, unknown>,
  { maxBytes, maxDescriptionCharacters }: { maxBytes: number; maxDescriptionCharacters: number },
): RssFeedItemContentFields {
  const allowed = (value: unknown) =>
    typeof value === 'string' && Buffer.byteLength(value) <= maxBytes ? value : ''
  const description = allowed(item.description)
  const summary = allowed(feedTextValue(item.summary))
  const contentText = allowed(itemJsonContentText(item))
  const mediaDescription = allowed(extractMediaDescription(item))

  const body = [
    allowed(itemContentEncoded(item)),
    allowed(feedTextValue(item.content)),
    allowed(itemJsonContentHtml(item)),
    textToHtml(contentText),
    description,
    summary,
    textToHtml(mediaDescription),
  ].find(html => hasVisibleRssText(html) || extractFirstImageSrc(html))
  const preview =
    [allowed(item.contentSnippet), description, summary].map(visibleRssText).find(Boolean) ??
    [mediaDescription, contentText].map(collapseWhitespace).find(Boolean)

  return {
    ...(body && { body_html: body }),
    ...(preview && { description: truncate(preview, maxDescriptionCharacters) }),
  }
}

function textToHtml(text: string): string {
  return escapeHtml(text).replace(/\r?\n/g, '<br>')
}

function collapseWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

function truncate(text: string, maxCharacters: number): string {
  if (text.length <= maxCharacters) return text
  // By code point: PostgreSQL rejects half of a surrogate pair.
  return Array.from(text).slice(0, maxCharacters).join('')
}
