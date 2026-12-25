import type { CrawlerHtmlToMarkdownOptions } from '@services/crawlers/html-to-md-config'
import { extractHtmlContent, isHtmlContentType } from '@vouchington/crawler-html'
import { parseTextCharset, extractTextDocument } from './extract-content.mts'
import { readFile } from 'node:fs/promises'
import { CRAWLER_USER_AGENT } from '@voucha/config'
import { cancelResponseBody, fetchWithTimeout, handleHttpErrors } from '@modules/utils/http'
import { isTimeoutError } from '@vouchington/http-transport/fetch'
import type { CrawlerHtmlOptions, CrawlerHtmlResult } from './types.mts'
import { writeResponseToTemporaryFile } from './response-file.mts'
import { planCrawlerEmbed } from '@services/crawl-embeds/embed-resolver'
import { trackCrawlerRequest } from '@services/analytics'
import { extractDomain } from '@ts-shared/utils/urls'
import {
  HttpRateLimitError,
  HttpServerError,
  HttpResponseSizeError,
  HttpNoBodyError,
} from '@vouchington/sentry'
import {
  CrawlerTimeoutError,
  CrawlerNetworkError,
  CrawlerRateLimitError,
  CrawlerServerError,
  CrawlerResponseSizeExceededError,
} from '@modules/on-error/errors'

export type { CrawlerHtmlOptions, CrawlerHtmlResult } from './types.mts'

export const DEFAULT_REQUEST_TIMEOUT_MS = 5000
export const DEFAULT_RESPONSE_TIMEOUT_MS = 5000
const DEFAULT_MAX_RESPONSE_SIZE_BYTES = 10 * 1024 * 1024
const MAX_CRAWLER_HTML_BYTES = 4 * 1024 * 1024

/**
 * Fetches an HTML, Markdown, or plain-text response under Vouchington transport policy. HTML is parsed
 * by vurst-html and returns `htmlFile`; text is normalized locally and does not.
 */
/* no-mistakes: integration=http */
async function fetchCrawlerHtml(
  {
    url,
    lastModifiedAt,
    etag,
    requestTimeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
    responseTimeoutMs = DEFAULT_RESPONSE_TIMEOUT_MS,
    maxResponseSizeBytes = DEFAULT_MAX_RESPONSE_SIZE_BYTES,
    skipEmbedResolution = false,
    resolvedAddresses,
  }: CrawlerHtmlOptions,
  markdownOptions: CrawlerHtmlToMarkdownOptions,
  progress: { responseStatus: number | null } = { responseStatus: null },
): Promise<CrawlerHtmlResult> {
  const startedAt = new Date()
  const headers: Record<string, string> = {
    'User-Agent': CRAWLER_USER_AGENT,
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Encoding': 'gzip, deflate, br',
  }
  if (lastModifiedAt) headers['If-Modified-Since'] = lastModifiedAt
  if (etag) headers['If-None-Match'] = etag

  const { response, responseSignal } = await fetchWithTimeout({
    url,
    headers,
    requestTimeoutMs,
    responseTimeoutMs,
    resolvedAddresses,
  })
  progress.responseStatus = response.status
  const response_headers = Object.fromEntries(response.headers?.entries() ?? [])
  const output: CrawlerHtmlResult = {
    request_headers: headers,
    response_headers,
    response_status_code: response.status,
    crawl_started_at: startedAt,
    crawl_completed_at: new Date(),
  }

  if (response.status === 204 || response.status === 304) {
    cancelResponseBody(response)
    return output
  }

  // Redirect handling consumes only status and headers. An unused body must not delay or
  // prevent following the Location, even when the origin never finishes sending it.
  if ([301, 302, 303, 307, 308].includes(response.status) && response.headers.get('location')) {
    cancelResponseBody(response)
    return output
  }

  handleHttpErrors({ response, url })
  // Non-429 4xx responses are terminal error statuses whose HTML bodies are never indexed,
  // snapshotted, or followed for canonical links; cancel before returning so a stalling origin
  // cannot hold a worker or turn a 4xx into a retryable timeout.
  if (response.status >= 400) {
    cancelResponseBody(response)
    return output
  }
  const contentType = response.headers?.get('content-type')
  const textCharset = parseTextCharset(contentType)
  if (!contentType || !(textCharset || isHtmlContentType(contentType))) {
    cancelResponseBody(response)
    return output
  }

  const responseFile = await writeResponseToTemporaryFile(
    response,
    url,
    Math.min(maxResponseSizeBytes, MAX_CRAWLER_HTML_BYTES),
    responseSignal,
  )
  try {
    const body = await readFile(responseFile.filePath)
    if (textCharset) {
      const content = extractTextDocument(body, textCharset)
      await responseFile.cleanup()
      return { ...output, content }
    }
    const content = await extractHtmlContent(body, contentType, markdownOptions)
    const plan = skipEmbedResolution ? undefined : await planCrawlerEmbed(url, content)
    return {
      ...output,
      content,
      ...(plan !== undefined && {
        embedMetadata: plan?.embed ?? null,
        embedOEmbedUrl: plan?.oEmbedUrl ?? null,
      }),
      htmlFile: responseFile,
    }
  } catch (err) {
    await responseFile.cleanup()
    throw err
  }
}

export default async function CrawlerHtml(
  options: CrawlerHtmlOptions,
  markdownOptions: CrawlerHtmlToMarkdownOptions,
): Promise<CrawlerHtmlResult> {
  const startedAt = new Date()
  const {
    url,
    requestTimeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
    responseTimeoutMs = DEFAULT_RESPONSE_TIMEOUT_MS,
  } = options
  const domain = extractDomain(url)

  // Lets a failure after headers arrived be told apart from one where the hostname never answered.
  const progress = { responseStatus: null as number | null }
  try {
    const result = await fetchCrawlerHtml(options, markdownOptions, progress)
    const duration = Date.now() - startedAt.getTime()
    trackCrawlerRequest('html', domain, result.response_status_code, duration, true)
    return result
  } catch (err: unknown) {
    const duration = Date.now() - startedAt.getTime()

    if (isTimeoutError(err)) {
      trackCrawlerRequest('html', domain, 0, duration, false, 'CrawlerTimeoutError')
      // Which phase timed out is not recoverable from the error alone — both raise the same
      // DOMException('TimeoutError'). `timeoutMs` here only feeds the error message text, so pick
      // the request budget for a fast failure and the response budget once elapsed time has moved
      // past it (i.e. headers must have already arrived).
      const timedOutPhaseMs = duration < requestTimeoutMs ? requestTimeoutMs : responseTimeoutMs
      throw new CrawlerTimeoutError(url, timedOutPhaseMs, duration, err, progress.responseStatus)
    }

    if (err instanceof HttpRateLimitError) {
      trackCrawlerRequest('html', domain, err.status, duration, false, 'CrawlerRateLimitError')
      throw new CrawlerRateLimitError(url, err.status, duration, err.retryAfterMs, err)
    }

    if (err instanceof HttpServerError) {
      trackCrawlerRequest('html', domain, err.status, duration, false, 'CrawlerServerError')
      throw new CrawlerServerError(url, err.status, duration, err)
    }

    if (err instanceof HttpResponseSizeError) {
      trackCrawlerRequest('html', domain, 0, duration, false, 'ResponseSizeExceeded')
      throw new CrawlerResponseSizeExceededError(url, err.actualSize, err.maxSize, duration, err)
    }

    if (err instanceof HttpNoBodyError) {
      trackCrawlerRequest('html', domain, 0, duration, false, 'NoResponseBody')
      throw err
    }

    if (err instanceof Error) {
      trackCrawlerRequest('html', domain, 0, duration, false, 'CrawlerNetworkError')
      throw new CrawlerNetworkError(url, duration, err, progress.responseStatus)
    }

    trackCrawlerRequest('html', domain, 0, duration, false, 'UnknownError')
    throw err
  }
}
