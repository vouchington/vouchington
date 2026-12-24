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

/** Classifies an HTTP Content-Type header as HTML, text/Markdown, or unsupported. */
export function classifyCrawlContentType(
  contentType: string | null | undefined,
): CrawlContentKind | null {
  if (!contentType) return null
  try {
    const essence = new MIMEType(contentType).essence
    if (HTML_CONTENT_TYPES.includes(essence)) return 'html'
    if (TEXT_CONTENT_TYPES.includes(essence)) return 'text'
    return null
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
export function extractTextDocument(
  bytes: Buffer,
  contentType: string,
): CrawlerHtmlToMarkdownResult {
  const decoder = createTextDecoder(contentType)
  const cleaned = decoder
    .decode(bytes)
    .replaceAll('\0', '\uFFFD')
    .replaceAll('\r\n', '\n')
    .replaceAll('\r', '\n')
    .trim()
  return { content: cleaned, meta: {}, links: {} }
}

function createTextDecoder(contentType: string): TextDecoder {
  const charset = readCharset(contentType)
  try {
    return new TextDecoder(charset as ConstructorParameters<typeof TextDecoder>[0])
  } catch {
    return new TextDecoder('utf-8')
  }
}

function readCharset(contentType: string): string {
  try {
    return new MIMEType(contentType).params.get('charset') || 'utf8'
  } catch {
    return 'utf8'
  }
}
