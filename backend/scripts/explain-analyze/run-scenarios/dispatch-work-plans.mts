import { dispatchCrawlUrlsPerHostname } from '@services/crawls/dispatch-per-hostname'
import { dispatchTier1CrawlUrls, dispatchTier2CrawlUrls } from '@services/crawls/dispatch-tier-urls'
import { getCrawlDispatchLimits, type CrawlDispatchPageLimits } from '@services/crawls/work-limits'
import { dispatchReferralLinkCrawls } from '@services/crawler-referral-links/dispatch'
import { dispatchUnfurlReferralLinks } from '@services/referral-link-unfurl/dispatch'
import {
  prepareCrawlDispatchScale,
  prepareReferralCrawlScale,
  prepareReferralUnfurlScale,
} from '../seed-data/dispatch-work-plans.mts'
import { runAndCapture } from '../run-support.mts'
import { registerScenarioContract } from '../plan-expectations.mts'

export async function runDispatchWorkPlanScenarios(): Promise<void> {
  const crawl = await prepareCrawlDispatchScale()
  registerScenarioContract('dispatch-hostname-url-selectivity', {
    seededRows: crawl.seededRows,
    expectations: [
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
        { kind: 'usesIndexes', indexes: ['url_crawl_states_pkey', 'urls_pkey'] },
        { kind: 'maxProcessedRows', relation: 'url_crawl_states', max: 1100 },
        { kind: 'maxProcessedRows', relation: 'urls', max: 60 },
        { kind: 'custom', name: customName },
      ],
    })
  }
  // Match production batch_size (1000) in one bounded page so EXPLAIN gates cover real batch sizes
  // rather than a 1-row probe, while still avoiding mid-run DynamicConfig Valkey drift.
  const prodBatchSize = getCrawlDispatchLimits().batchSize
  const urlPageLimits: CrawlDispatchPageLimits = {
    batchSize: prodBatchSize,
    maxRows: prodBatchSize,
  }
  const referralPageLimits: CrawlDispatchPageLimits = { batchSize: 1, maxRows: 1 }
  const tierCursor = { afterId: crawl.afterId, sweepStartedAt: crawl.sweepStartedAt }
  await runAndCapture(
    'dispatch-hostname-url-selectivity',
    async () => {
      const dispatched = await dispatchCrawlUrlsPerHostname(
        crawl.hostnameId,
        { sweepStartedAt: crawl.sweepStartedAt, lane: 'healthy' },
        undefined,
        urlPageLimits,
      )
      if (dispatched.count !== prodBatchSize)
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
  await runAndCapture(
    'dispatch-tier1-url-selectivity',
    async () => {
      const dispatched = await dispatchTier1CrawlUrls(
        { ...tierCursor, lane: 'healthy' },
        undefined,
        urlPageLimits,
      )
      if (dispatched.count !== 50)
        throw new Error(`Missing Tier 1 healthy crawl candidates (count ${dispatched.count})`)
    },
    undefined,
    'dispatchTierCrawlUrls',
  )
  await runAndCapture(
    'dispatch-tier1-url-failing-selectivity',
    async () => {
      const dispatched = await dispatchTier1CrawlUrls(
        { ...tierCursor, lane: 'failing' },
        undefined,
        urlPageLimits,
      )
      if (dispatched.count !== 50)
        throw new Error(`Missing Tier 1 failing crawl candidates (count ${dispatched.count})`)
    },
    undefined,
    'dispatchTierCrawlUrls',
  )
  await runAndCapture(
    'dispatch-tier2-url-selectivity',
    async () => {
      const dispatched = await dispatchTier2CrawlUrls(
        { ...tierCursor, lane: 'healthy' },
        undefined,
        urlPageLimits,
      )
      if (dispatched.count !== 50)
        throw new Error(`Missing Tier 2 healthy crawl candidates (count ${dispatched.count})`)
    },
    undefined,
    'dispatchTierCrawlUrls',
  )
  await runAndCapture(
    'dispatch-tier2-url-failing-selectivity',
    async () => {
      const dispatched = await dispatchTier2CrawlUrls(
        { ...tierCursor, lane: 'failing' },
        undefined,
        urlPageLimits,
      )
      if (dispatched.count !== 50)
        throw new Error(`Missing Tier 2 failing crawl candidates (count ${dispatched.count})`)
    },
    undefined,
    'dispatchTierCrawlUrls',
  )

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
