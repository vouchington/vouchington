import {
  getRetryCrawlUrlCandidates,
  shouldEnqueueRetryCrawlUrlCandidates,
} from '@services/crawls/retry-candidates'
import { resolveFetchOutcomeAction } from '@services/crawls/fetch-outcome'
import { enqueueBulkCrawlUrls } from '@queues/crawler/enqueues'
import { CrawlerRateLimitError } from '@modules/on-error/errors'
import type { CrawlBasic } from '@services/crawls/types'

export const MAX_RATE_LIMIT_RETRIES = 3

export async function handleCrawlerProcessorError(urlId: string, error: unknown): Promise<unknown> {
  // Rate-limit errors: hostname rate_limit_ends_at is already persisted; complete cleanly
  // without creating a delayed replacement job or burning queue retries.
  if (error instanceof CrawlerRateLimitError) {
    const action = resolveFetchOutcomeAction({ kind: 'rate_limited' })
    if (!action.rethrow) return { rate_limited: true }
    throw error
  }
  if (shouldEnqueueRetryCrawlUrlCandidates(error)) {
    const retryCandidates = await getRetryCrawlUrlCandidates(urlId)
    if (retryCandidates) {
      await enqueueBulkCrawlUrls(
        retryCandidates.urlIds.map(id => ({ urlId: id })),
        {
          hostnameId: retryCandidates.hostnameId,
          rateLimitMs: retryCandidates.rateLimitMs,
        },
      )
    }
  }
  throw error
}

export function buildCrawlerJobResult(crawlResult: CrawlBasic): {
  url_id: string
  crawl_id: string
  response_status_code: number
} {
  return {
    url_id: crawlResult.url_id,
    crawl_id: crawlResult.id,
    response_status_code: crawlResult.response_status_code,
  }
}
