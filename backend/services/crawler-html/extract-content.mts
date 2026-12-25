import { MIMEType } from 'node:util'
import {
  decodeHtml,
  getContentFromHtml,
  type CrawlerHtmlToMarkdownOptions,
  type CrawlerHtmlToMarkdownResult,
} from '@jongleberry/vurst-html'

export type CrawlContentKind = 'html' | 'text'

const HTML_CONTENT_TYPES = ['text/html', 'application/xhtml+xml']
const TEXT_CONTENT_TYPES = ['text/markdown', 'text/plain']

export interface ParsedCrawlContentType {
  kind: CrawlContentKind
  charset: string
}

/** Parses an HTTP Content-Type header as HTML, text/Markdown, or unsupported. */
export function parseCrawlContentType(
  contentType: string | null | undefined,
): ParsedCrawlContentType | null {
  if (!contentType) return null
  try {
    const parsed = new MIMEType(contentType)
    const kind = HTML_CONTENT_TYPES.includes(parsed.essence)
      ? 'html'
      : TEXT_CONTENT_TYPES.includes(parsed.essence)
        ? 'text'
        : null
    return kind ? { kind, charset: parsed.params.get('charset') || 'utf8' } : null
  } catch {
    return null
  }
}

/** Decodes raw HTML bytes and extracts content with vurst-html's parse-limit protections. */
export async function extractHtmlDocument(
  bytes: Buffer,
  contentType: string,
  options: CrawlerHtmlToMarkdownOptions,
): Promise<CrawlerHtmlToMarkdownResult> {
  const decoded = await decodeHtml(bytes, contentType)
  return getContentFromHtml(Buffer.from(decoded, 'utf8'), options)
}

/**
 * Decodes and normalizes an untrusted text/markdown or text/plain response body.
 * TextDecoder strips a UTF-8 BOM and replaces invalid byte sequences with U+FFFD.
 */
export function extractTextDocument(bytes: Buffer, charset: string): CrawlerHtmlToMarkdownResult {
  const decoder = createTextDecoder(charset)
  const cleaned = decoder
    .decode(bytes)
    .replaceAll('\0', '\uFFFD')
    .replaceAll('\r\n', '\n')
    .replaceAll('\r', '\n')
    .trim()
  return { content: cleaned, meta: {}, links: {} }
}

function createTextDecoder(charset: string): TextDecoder {
  try {
    return new TextDecoder(charset as ConstructorParameters<typeof TextDecoder>[0])
  } catch {
    return new TextDecoder('utf-8')
  }
}
