import { getContentFromHtml } from '@jongleberry/vurst-html'
import type { BrowserCrawlResult } from '@vouchington/browser-crawl'
import type { Crawler } from '@services/crawlers'
import { applyCrawlerRules } from '@services/crawlers/apply-rules'
import type { CrawlerHtmlStructuredObject } from '@services/crawls/types'

/** The crawl columns for a page the browser returned HTML for, and whether the parser refused it. */
export async function readBrowserPage(html: string, result: BrowserCrawlResult, crawler: Crawler) {
  const content = await getContentFromHtml(Buffer.from(html, 'utf8'), applyCrawlerRules(crawler))
  const refused = isParserRefusal(content, result)
  return {
    refused,
    fields: {
      markdown: refused ? toStorableText(result.text ?? '') : content.content || '',
      title: refused ? toStorableText(result.title) || null : (content.title ?? null),
      links: (content.links ?? {}) as CrawlerHtmlStructuredObject,
      meta_tags: (content.meta ?? {}) as CrawlerHtmlStructuredObject,
      language: content.lang ?? null,
    },
  }
}

// Text from the browser is page text: PostgreSQL rejects NUL, which the parser would have replaced.
export function toStorableText(text: string): string {
  return text.replaceAll('\0', '\uFFFD')
}

/**
 * The parser returns an empty result, not an error, for HTML over its nesting or work limits. This
 * infers that from a browser title or text with nothing parsed, so a page with no title, meta or
 * links whose body the crawler's selectors remove also counts.
 */
function isParserRefusal(
  content: Awaited<ReturnType<typeof getContentFromHtml>>,
  result: BrowserCrawlResult,
): boolean {
  const parsedNothing =
    !content.content &&
    !content.title &&
    Object.keys(content.meta ?? {}).length === 0 &&
    Object.keys(content.links ?? {}).length === 0
  return parsedNothing && (result.title !== '' || result.contentLength > 0)
}
