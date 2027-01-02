import net from 'node:net'
import { updateReferralLinkAfterCrawl } from '@services/crawler-referral-links'
import { crawlWithBrowser } from '@services/browser-crawl'
import type { BrowserCrawlResult } from '@vouchington/browser-crawl'
import { isUrlCrawlable } from '@services/urls-domains-robots'
import { isPrivateIp } from 'ssrf-guard'
import { CRAWLER_USER_AGENT } from '@voucha/config'
import type { Crawler } from '@services/crawlers'
import { createCrawl } from '@services/crawls/create'
import { updateCrawl } from '@services/crawls/update'
import { getCrawlById } from '@services/crawls/get'
import { getCrawlErrorState } from '@services/crawls/error-state'
import { HttpNoBodyError } from '@vouchington/sentry'
import {
  CrawlerConnectError,
  CrawlerRateLimitError,
  CrawlerTimeoutError,
  CrawlerNetworkError,
  CrawlerSsrfError,
} from '@modules/on-error/errors'
import onError from '@modules/on-error'
import { readBrowserPage, toStorableBodyText, toStorableText } from './processors/page-content.mts'
import { logger } from '@ts-shared/utils/logger'

function isLocalOrPrivateHostname(hostname: string): boolean {
  const cleaned = hostname.replace(/(?<!\.)\.+$/, '').replace(/^\[(.+)\]$/, '$1')
  return (
    cleaned === 'localhost' ||
    cleaned.endsWith('.local') ||
    (net.isIP(cleaned) !== 0 && isPrivateIp(cleaned))
  )
}

export async function processBrowserCrawl(
  url: { id: string; url: string; hostname: { id: string; hostname: string } },
  linkId: string,
  crawler: Crawler,
): Promise<void> {
  if (isLocalOrPrivateHostname(url.hostname.hostname)) return

  const isCrawlable = await isUrlCrawlable(url.url, CRAWLER_USER_AGENT).catch((err: unknown) => {
    onError(err instanceof Error ? err : new Error(String(err)))
    return false
  })
  if (!isCrawlable) return

  const crawl = await createCrawl(url.id, crawler.id)
  try {
    const result = await crawlWithBrowser(url.url)
    await handleBrowserCrawlResult(url.id, linkId, crawler, crawl.id, result)
  } catch (err) {
    let recordingFailed = false
    let recordingError: unknown
    try {
      const current = await getCrawlById(crawl.id, url.id, { readOnly: false })
      if (current && !current.completed_at) {
        await updateCrawl(crawl.id, url.id, {
          completed_at: new Date(),
          ...getCrawlErrorState(err),
          preserveFailureStampOnRateLimit: true,
        })
      }
    } catch (recordingErr) {
      recordingFailed = true
      recordingError = recordingErr
    }
    if (!recordingFailed) {
      await handleBrowserCrawlError(linkId, err)
      return
    }
    const errors = [err, recordingError]
    try {
      await handleBrowserCrawlError(linkId, err)
    } catch (handlerErr) {
      if (handlerErr !== err) errors.push(handlerErr)
    }
    throw new AggregateError(errors, 'Browser crawl and reservation recording failed', {
      cause: err,
    })
  }
}

async function handleBrowserCrawlResult(
  urlId: string,
  linkId: string,
  crawler: Crawler,
  reservedCrawlId: string,
  result: BrowserCrawlResult,
): Promise<void> {
  const isNotFound = result.statusCode === 404 || result.statusCode === 410

  let crawlId: string | undefined
  if (result.html) {
    const { refused, fields } = await readBrowserPage(result.html, result, crawler)
    if (refused) {
      logger.warn('Refused browser-crawled HTML', {
        event: 'browser_crawl_html_refused',
        crawl_id: reservedCrawlId,
        reason: 'parser_returned_nothing',
      })
    }
    await updateCrawl(reservedCrawlId, urlId, {
      response_status_code: result.statusCode,
      completed_at: new Date(),
      preserveFailureStampOnRateLimit: true,
      ...fields,
    })
    crawlId = reservedCrawlId
  } else {
    // The browser omits HTML over its size limit; its title and rendered text are what is left.
    const browserTitle = toStorableText(result.title)
    const browserText = toStorableBodyText(result.text ?? '')
    await updateCrawl(reservedCrawlId, urlId, {
      response_status_code: result.statusCode,
      completed_at: new Date(),
      preserveFailureStampOnRateLimit: true,
      ...(browserTitle ? { title: browserTitle } : {}),
      ...(browserText ? { markdown: browserText } : {}),
    })
    if (browserText) crawlId = reservedCrawlId
  }

  await updateReferralLinkAfterCrawl(linkId, {
    success: result.hasContent && !isNotFound,
    immediateDeactivation: isNotFound,
    crawlId,
  })
}

async function handleBrowserCrawlError(linkId: string, error: unknown): Promise<void> {
  // Provider/connect-phase failures (rate limits, CDP connect/setup failures) are unrelated
  // to the target link's health: rethrow so GlideMQ retries with backoff instead of marking
  // the referral link failed.
  if (error instanceof CrawlerRateLimitError || error instanceof CrawlerConnectError) throw error
  const isCrawlHealthFailure =
    error instanceof CrawlerTimeoutError ||
    error instanceof CrawlerNetworkError ||
    error instanceof CrawlerSsrfError ||
    error instanceof HttpNoBodyError
  if (isCrawlHealthFailure) {
    await updateReferralLinkAfterCrawl(linkId, { success: false })
  }
  onError(error instanceof Error ? error : new Error(String(error)))
  if (!isCrawlHealthFailure) throw error
}
