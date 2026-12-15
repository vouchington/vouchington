import { crawlStateByUrl, crawlStateLane } from '../crawl-state-indexes.mts'
import {
  fetchRetryConfig,
  FETCH_RETRY_INTERVAL_DEFAULT_MS,
} from '@services/crawlers/fetch-retry-config'
import { dispatchCrawlUrlsPerHostname } from '@services/crawls/dispatch-per-hostname'
import { dispatchTier1CrawlUrls, dispatchTier2CrawlUrls } from '@services/crawls/dispatch-tier-urls'
import type { CrawlDispatchPageLimits } from '@services/crawls/work-limits'
import { dispatchReferralLinkCrawls } from '@services/crawler-referral-links/dispatch'
import { dispatchUnfurlReferralLinks } from '@services/referral-link-unfurl/dispatch'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import {
  cleanupCrawlDispatchScale,
  prepareCrawlDispatchScale,
  prepareReferralCrawlScale,
  prepareReferralUnfurlScale,
} from '../seed-data/dispatch-work-plans.mts'
import { runAndCapture } from '../run-support.mts'
import { registerScenarioContract } from '../plan-expectations.mts'
import { recordScenarioFailure } from '../scenario-failures.mts'

export async function runDispatchWorkPlanScenarios(): Promise<void> {
  await fetchRetryConfig.waitForInitialization()
  const crawl = await prepareCrawlDispatchScale()
  // Pin to production default batch_size (1000) so EXPLAIN gates do not drift with live Valkey config.
  const urlPageLimits: CrawlDispatchPageLimits = { batchSize: 1000, maxRows: 1000 }
  const tierCursor = { afterId: crawl.afterId, sweepStartedAt: crawl.sweepStartedAt }
  const restoreRetryInterval = overrideDynamicConfigFieldsForTest(fetchRetryConfig, {
    retry_interval_ms: FETCH_RETRY_INTERVAL_DEFAULT_MS,
  })
  let runError: Error | undefined
  let cleanupError: Error | undefined
  try {
    registerScenarioContract('dispatch-hostname-url-selectivity', {
      seededRows: crawl.seededRows,
      expectations: [
        crawlStateLane('healthy'),
        { kind: 'usesIndexes', indexes: ['idx_url_crawl_states__hostname_healthy'] },
        { kind: 'maxBitmapIndexRows', max: 1005 },
        { kind: 'maxProcessedRows', relation: 'url_crawl_states', max: 1005 },
        { kind: 'maxProcessedRows', relation: 'urls', max: 1005 },
        { kind: 'custom', name: 'dispatchUrlHostnameHealthy' },
      ],
    })
    registerScenarioContract('dispatch-hostname-url-failing-selectivity', {
      seededRows: crawl.seededRows,
      expectations: [
        crawlStateLane('failing'),
        { kind: 'usesIndexes', indexes: ['idx_url_crawl_states__hostname_failing'] },
        { kind: 'maxBitmapIndexRows', max: 105 },
        { kind: 'maxProcessedRows', relation: 'url_crawl_states', max: 105 },
        { kind: 'maxProcessedRows', relation: 'urls', max: 105 },
        { kind: 'custom', name: 'dispatchUrlHostnameFailing' },
      ],
    })
    for (const [id, customName] of [
      ['dispatch-tier1-url-selectivity', 'dispatchUrlTier1'],
      ['dispatch-tier1-url-failing-selectivity', 'dispatchUrlTier1'],
      ['dispatch-tier2-url-selectivity', 'dispatchUrlTier2'],
      ['dispatch-tier2-url-failing-selectivity', 'dispatchUrlTier2'],
    ] as const) {
      registerScenarioContract(id, {
        seededRows: crawl.seededRows,
        expectations: [
          crawlStateByUrl,
          { kind: 'usesIndexes', indexes: ['url_crawl_states_pkey', 'urls_pkey'] },
          { kind: 'maxProcessedRows', relation: 'url_crawl_states', max: 1100 },
          { kind: 'maxProcessedRows', relation: 'urls', max: 60 },
          { kind: 'custom', name: customName },
        ],
      })
    }
    await runAndCapture(
      'dispatch-hostname-url-selectivity',
      async () => {
        const dispatched = await dispatchCrawlUrlsPerHostname(
          crawl.hostnameId,
          { sweepStartedAt: crawl.sweepStartedAt, lane: 'healthy' },
          undefined,
          urlPageLimits,
        )
        if (dispatched.count !== urlPageLimits.batchSize)
          throw new Error(`Missing hostname healthy crawl candidates (count ${dispatched.count})`)
      },
      undefined,
      'dispatchCrawlUrlsPerHostname',
    )
    await runAndCapture(
      'dispatch-hostname-url-failing-selectivity',
      async () => {
        const dispatched = await dispatchCrawlUrlsPerHostname(
          crawl.hostnameId,
          { sweepStartedAt: crawl.sweepStartedAt, lane: 'failing' },
          undefined,
          urlPageLimits,
        )
        if (dispatched.count !== 100)
          throw new Error(`Missing hostname failing crawl candidates (count ${dispatched.count})`)
      },
      undefined,
      'dispatchCrawlUrlsPerHostname',
    )
    for (const [id, fn, lane, label] of [
      ['dispatch-tier1-url-selectivity', dispatchTier1CrawlUrls, 'healthy', 'Tier 1 healthy'],
      [
        'dispatch-tier1-url-failing-selectivity',
        dispatchTier1CrawlUrls,
        'failing',
        'Tier 1 failing',
      ],
      ['dispatch-tier2-url-selectivity', dispatchTier2CrawlUrls, 'healthy', 'Tier 2 healthy'],
      [
        'dispatch-tier2-url-failing-selectivity',
        dispatchTier2CrawlUrls,
        'failing',
        'Tier 2 failing',
      ],
    ] as const) {
      await runAndCapture(
        id,
        async () => {
          const dispatched = await fn({ ...tierCursor, lane }, undefined, urlPageLimits)
          if (dispatched.count !== 50)
            throw new Error(`Missing ${label} crawl candidates (count ${dispatched.count})`)
        },
        undefined,
        'dispatchTierCrawlUrls',
      )
    }
  } catch (err) {
    runError = err instanceof Error ? err : new Error(String(err))
  } finally {
    restoreRetryInterval()
    try {
      await cleanupCrawlDispatchScale(crawl)
    } catch (err) {
      cleanupError = err instanceof Error ? err : new Error(String(err))
    }
  }
  if (runError !== undefined) recordScenarioFailure('dispatch-url-scale', runError)
  if (cleanupError !== undefined) recordScenarioFailure('dispatch-url-scale-cleanup', cleanupError)
}

export async function runReferralDispatchWorkPlanScenarios(): Promise<void> {
  const referralPageLimits: CrawlDispatchPageLimits = { batchSize: 1, maxRows: 1 }
  const referral = await prepareReferralCrawlScale()
  registerScenarioContract('dispatch-referral-crawl-due-selectivity', {
    seededRows: { user_referral_program_links: 10004 },
    expectations: [{ kind: 'custom', name: 'dispatchReferralCrawlSelectivity' }],
  })
  await runAndCapture(
    'dispatch-referral-crawl-due-selectivity',
    async () => {
      const result = await dispatchReferralLinkCrawls({
        cursor: {
          sweepStartedAt: referral.sweepStartedAt,
          afterWork: { dueAt: '-infinity', id: referral.skipped[0] },
        },
        limits: referralPageLimits,
      })
      if (
        result.count !== 0 ||
        !result.hasMore ||
        referral.skipped.length !== 2 ||
        referral.healthy.length !== 2
      )
        throw new Error('Missing retry-filtered due page')
    },
    undefined,
    'dispatchReferralLinkCrawls',
  )

  const unfurl = await prepareReferralUnfurlScale()
  registerScenarioContract('dispatch-referral-unfurl-due-selectivity', {
    seededRows: { user_referral_program_links: 20014 },
    expectations: [{ kind: 'custom', name: 'dispatchReferralUnfurlSelectivity' }],
  })
  await runAndCapture(
    'dispatch-referral-unfurl-due-selectivity',
    async () => {
      const result = await dispatchUnfurlReferralLinks(
        {
          sweepStartedAt: unfurl.dueAt,
          after: {
            requestedAt: new Date(new Date(unfurl.dueAt).getTime() - 1).toISOString(),
            id: unfurl.ids[0],
          },
        },
        undefined,
        { limits: referralPageLimits },
      )
      if (result.count !== 1 || !result.hasMore)
        throw new Error('Missing bounded pending-unfurl page')
    },
    undefined,
    'dispatchUnfurlReferralLinks',
  )
}
