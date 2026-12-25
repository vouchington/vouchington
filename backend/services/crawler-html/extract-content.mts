import { MIMEType } from 'node:util'
import type { CrawlerHtmlToMarkdownResult } from '@vouchington/crawler-html'

const TEXT_CONTENT_TYPES = ['text/markdown', 'text/plain']

/** Returns the charset of a text/markdown or text/plain Content-Type header, or null otherwise. */
export function parseTextCharset(contentType: string | null | undefined): string | null {
  if (!contentType) return null
  try {
    const parsed = new MIMEType(contentType)
    if (!TEXT_CONTENT_TYPES.includes(parsed.essence)) return null
    return parsed.params.get('charset') || 'utf8'
  } catch {
    return null
  }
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
