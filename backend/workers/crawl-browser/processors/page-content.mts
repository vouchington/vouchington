import { getContentFromHtml, type CrawlerHtmlToMarkdownOptions } from '@jongleberry/vurst-html'
import type { BrowserCrawlResult } from '@vouchington/browser-crawl'
import { MAX_TEXT_BYTES } from '@services/browser-crawl'
import type { Crawler } from '@services/crawlers'
import { applyCrawlerRules } from '@services/crawlers/apply-rules'
import type { CrawlerHtmlStructuredObject } from '@services/crawls/types'

type ParsedContent = Awaited<ReturnType<typeof getContentFromHtml>>

/** The crawl columns for a page the browser returned HTML for, and whether the parser refused it. */
export async function readBrowserPage(html: string, result: BrowserCrawlResult, crawler: Crawler) {
  const buffer = Buffer.from(html, 'utf8')
  const options = applyCrawlerRules(crawler)
  const content = await getContentFromHtml(buffer, options)
  const refused = await isParserRefusal(buffer, options, content, result)
  return {
    refused,
    fields: {
      markdown: refused ? toStorableBodyText(result.text ?? '') : content.content || '',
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
 * The browser cuts its text to the byte limit inside the crawled page, where the page's own scripts
 * run, so the limit is applied again here, after the replacement that can lengthen the text.
 */
export function toStorableBodyText(text: string, maxBytes = MAX_TEXT_BYTES): string {
  const bytes = Buffer.from(toStorableText(text), 'utf8')
  if (bytes.length <= maxBytes) return bytes.toString('utf8')
  let end = maxBytes
  // Step back over continuation bytes so the cut does not split a character.
  while (end > 0 && (bytes.readUInt8(end) & 0xc0) === 0x80) end -= 1
  return bytes.toString('utf8', 0, end)
}

/**
 * The parser returns an empty result, not an error, for HTML over its nesting or work limits. This
 * infers that when the browser saw a title or text, and nothing parses even without the crawler's
 * removal rules, which can empty a page on their own.
 */
async function isParserRefusal(
  html: Buffer,
  { maxDepth, maxWorkPerByte }: CrawlerHtmlToMarkdownOptions,
  content: ParsedContent,
  result: BrowserCrawlResult,
): Promise<boolean> {
  const browserSawSomething = result.title !== '' || result.contentLength > 0
  if (!browserSawSomething || !parsedNothing(content)) return false
  return parsedNothing(await getContentFromHtml(html, { maxDepth, maxWorkPerByte }))
}

function parsedNothing(content: ParsedContent): boolean {
  return (
    !content.content &&
    !content.title &&
    Object.keys(content.meta ?? {}).length === 0 &&
    Object.keys(content.links ?? {}).length === 0
  )
}
