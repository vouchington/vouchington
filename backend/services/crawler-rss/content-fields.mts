import type { RssFeedItemToUpsert } from '@services/rss-feed-items/types'
import {
  feedTextValue,
  itemContentEncoded,
  itemJsonContentHtml,
  itemJsonContentText,
} from '@services/rss-feed-items/clean-helpers'
import { extractMediaDescription } from '@services/rss-feed-items/media-community'

/** The fields that can hold an item's body, as HTML or as plain text. */
export type RssFeedItemContentFields = Pick<
  RssFeedItemToUpsert,
  | 'content'
  | 'content:encoded'
  | 'description'
  | 'summary'
  | 'contentSnippet'
  | 'content:encodedSnippet'
  | 'media:description'
>

export function readContentFields(item: Record<string, unknown>): RssFeedItemContentFields {
  const contentEncoded = itemContentEncoded(item)
  const mediaDescription = extractMediaDescription(item)
  return {
    content: feedTextValue(item.content) ?? contentEncoded ?? itemJsonContentHtml(item),
    'content:encoded': contentEncoded,
    description: stringValue(item.description) ?? itemJsonContentText(item),
    summary: feedTextValue(item.summary),
    contentSnippet: stringValue(item.contentSnippet),
    'content:encodedSnippet': stringValue(item['content:encodedSnippet']),
    ...(mediaDescription && { 'media:description': mediaDescription }),
  }
}

/**
 * Leaves out each field over the limit, so readers fall back to the item's shorter fields, such as
 * its description. HTML is never cut short, because half a document is not valid HTML.
 */
export function dropOversizedContent(
  fields: RssFeedItemContentFields,
  maxBytes: number,
): RssFeedItemContentFields {
  return Object.fromEntries(
    Object.entries(fields).filter(
      ([, value]) => value === undefined || Buffer.byteLength(value, 'utf8') <= maxBytes,
    ),
  )
}

function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}
