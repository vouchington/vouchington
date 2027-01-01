import { upsertRssFeedItems } from '@services/rss-feed-items'
import onError from '@modules/on-error'
import { stampRssFeedFetchOutcome } from './fetch-state.mts'
import { reclassifyRssFeedTypeIfNeeded } from './reclassify-feed-type.mts'
import {
  persistRssFeedCrawlAndMetadata,
  getLatestRssFeedCrawlForFeedWithOptions,
} from './crawls.mts'
import CrawlerRss from '@services/crawler-rss'
import { handleRssFeedRedirect } from './fetch-redirect.mts'
import { getRssFeedByIdToFetch, type RssFeedToFetch } from './get-to-fetch.mts'
import * as fetchFailures from './fetch-failures.mts'
import { checkRssFeedCrawlable } from './fetch-robots-check.mts'
import {
  handleRssFetchRateLimitError,
  recordRssFetchHostnameFailure,
  recordRssFetchHostnameSuccess,
  runRssFetchPreflight,
} from './fetch-hostname-health.mts'
import { persistFeedMetadataAndReconcileLanguage } from './reconcile-item-language.mts'
import { buildRssFetchOptions } from './fetch-options.mts'
import { buildTrackedRssFeedItemsFromFeed } from './fetch-items.mts'
import { syncWebsubFromFetchedFeed } from './websub/sync-fetched-feed.mts'
const MAX_REDIRECT_HOPS = 5
type FetchRssFeedDependencies = {
  checkRssFeedCrawlable: typeof checkRssFeedCrawlable
  crawlerRss: typeof CrawlerRss
  resolveDnsCanary: () => Promise<void>
  upsertRssFeedItems: typeof upsertRssFeedItems
}
type FetchRssFeedOptions = { isFinalAttempt?: boolean; visitedUrls?: Set<string> }
type LatestRssFeedCrawl = Awaited<ReturnType<typeof getLatestRssFeedCrawlForFeedWithOptions>>
type FetchedFeedResponse = Pick<
  Awaited<ReturnType<typeof CrawlerRss>>,
  'responseCode' | 'feed' | 'contentSha256'
>

async function resolveFetchedFeedContent(
  rssFeedId: string,
  data: FetchedFeedResponse,
  latestCrawlSummary: LatestRssFeedCrawl,
): Promise<{
  parsedFeed: NonNullable<FetchedFeedResponse['feed']>
  contentSha256: Buffer
  feedUnchanged: boolean
} | null> {
  const latestCrawl =
    data.responseCode === 304
      ? await getLatestRssFeedCrawlForFeedWithOptions(rssFeedId, { includeFeedData: true })
      : latestCrawlSummary
  const parsedFeed =
    data.feed ?? (data.responseCode === 304 ? (latestCrawl?.feed_data ?? null) : null)
  const contentSha256 =
    data.contentSha256 ??
    (data.responseCode === 304 ? (latestCrawl?.feed_data_sha256 ?? null) : null)
  if (parsedFeed == null || contentSha256 == null) return null
  const feedUnchanged = Boolean(
    latestCrawl?.feed_data_sha256 && latestCrawl.feed_data_sha256.equals(contentSha256),
  )
  return { parsedFeed, contentSha256, feedUnchanged }
}

export async function fetchRssFeed(
  rssFeedId: string,
  ttl: number = 60_000,
  overrideUrl: string | null = null,
  hopCount: number = 0,
  dependencies: Partial<FetchRssFeedDependencies> = {},
  fetchOptions: FetchRssFeedOptions = {},
) {
  const isFinalAttempt = fetchOptions.isFinalAttempt ?? true
  const visitedUrls = fetchOptions.visitedUrls ?? new Set<string>()
  const crawlableCheck = dependencies.checkRssFeedCrawlable ?? checkRssFeedCrawlable
  const fetchCrawlerRss = dependencies.crawlerRss ?? CrawlerRss
  const upsertItems = dependencies.upsertRssFeedItems ?? upsertRssFeedItems
  let skipFinalFailureStamp = false
  try {
    const rssFeed = await getRssFeedByIdToFetch(rssFeedId, { ttl })
    if (!rssFeed) return []
    const feedUrl = overrideUrl ?? rssFeed.url
    visitedUrls.add(feedUrl)
    const fetchHostnameId = await runRssFetchPreflight({
      rssFeedId,
      rssFeed,
      feedUrl,
      crawlableCheck,
    })
    if (!fetchHostnameId) return []
    const latestCrawlSummary = await getLatestRssFeedCrawlForFeedWithOptions(rssFeedId, {
      includeFeedData: false,
    })
    const options = buildRssFetchOptions(rssFeed, ttl, {
      canReplayFeedBody: latestCrawlSummary?.feed_data_sha256 != null,
    })
    let data: Awaited<ReturnType<typeof fetchCrawlerRss>>
    try {
      data = await fetchCrawlerRss(feedUrl, options)
      await recordRssFetchHostnameSuccess(fetchHostnameId)
    } catch (err) {
      if (await handleRssFetchRateLimitError(err, fetchHostnameId, feedUrl)) return []
      await recordRssFetchHostnameFailure(err, fetchHostnameId, dependencies.resolveDnsCanary)
      if (
        await fetchFailures.maybeSoftDeletePermanentFetchErrorForFetch({
          error: err,
          feedUrl,
          rssFeedId,
          policy: rssFeed,
          fetchHostnameId,
        })
      ) {
        skipFinalFailureStamp = true
      }
      throw err
    }
    const persistFetchResult = (
      params: Omit<
        Parameters<typeof persistRssFeedCrawlAndMetadata>[0],
        'rssFeedId' | 'currentMetadata'
      >,
    ) =>
      persistRssFeedCrawlAndMetadata({
        rssFeedId,
        currentMetadata: { etag: rssFeed.etag, lastModifiedAt: rssFeed.last_modified_at },
        ...params,
      })
    if ('redirect' in data && data.redirect) {
      const action = await handleRssFeedRedirect({
        rssFeedId,
        rssFeed: rssFeed as RssFeedToFetch,
        currentUrl: feedUrl,
        visitedUrls,
        data,
        hopCount,
        maxHops: MAX_REDIRECT_HOPS,
        persistFetchResult,
      })
      if (action.type === 'follow') {
        skipFinalFailureStamp = true
        return await fetchRssFeed(rssFeedId, 0, action.url, hopCount + 1, dependencies, {
          ...fetchOptions,
          visitedUrls,
        })
      }
      return []
    }
    const resolved = await resolveFetchedFeedContent(rssFeedId, data, latestCrawlSummary)
    if (!resolved) {
      await persistFetchResult({ responseCode: data.responseCode, headers: data.headers })
      return []
    }
    const { parsedFeed, contentSha256, feedUnchanged } = resolved
    // Push is an addition to polling, so a failure here never fails the fetch.
    await syncWebsubFromFetchedFeed({ rssFeedId, feedUrl, data, feed: parsedFeed }).catch(onError)
    const persistedFeedData =
      data.responseCode !== 304 ? { feedData: parsedFeed, feedDataSha256: contentSha256 } : {}
    const languageChanged = await persistFeedMetadataAndReconcileLanguage(
      rssFeedId,
      parsedFeed,
      rssFeed.title,
      rssFeed.declared_language,
      rssFeed.feed_type,
    )
    const validItems = feedUnchanged
      ? []
      : buildTrackedRssFeedItemsFromFeed(rssFeedId, parsedFeed, feedUrl)
    if (feedUnchanged || validItems.length === 0) {
      await persistFetchResult({
        responseCode: data.responseCode,
        headers: data.headers,
        ...persistedFeedData,
      })
      return []
    }
    const [items] = await Promise.all([
      upsertItems(rssFeedId, validItems, { redetectLanguage: languageChanged }),
      reclassifyRssFeedTypeIfNeeded(
        rssFeedId,
        { url: feedUrl, feed_type: rssFeed.feed_type },
        validItems,
      ),
    ])
    await persistFetchResult({
      responseCode: data.responseCode,
      headers: data.headers,
      ...persistedFeedData,
    })
    return items
  } catch (err) {
    if (!skipFinalFailureStamp) {
      await stampRssFeedFetchOutcome(rssFeedId, { kind: 'error', isFinalAttempt }).catch(onError)
    }
    throw err
  }
}
