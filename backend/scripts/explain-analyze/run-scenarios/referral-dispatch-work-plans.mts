import { dispatchReferralLinkCrawls } from '@services/crawler-referral-links/dispatch'
import type { CrawlDispatchPageLimits } from '@services/crawls/work-limits'
import { dispatchUnfurlReferralLinks } from '@services/referral-link-unfurl/dispatch'
import {
  deleteTestRobotsTxtCache,
  setTestRobotsTxtCache,
} from '@voucha/test-helpers/entities/dispatch'
import {
  prepareReferralCrawlScale,
  prepareReferralUnfurlScale,
} from '../seed-data/dispatch-work-plans.mts'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'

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

  await runReferralDispatchPageScenarios(referral, unfurl)
}

/** A default-sized page resumed inside a 10,000-row tie, where only the id separates rows. */
async function runReferralDispatchPageScenarios(
  referral: Awaited<ReturnType<typeof prepareReferralCrawlScale>>,
  unfurl: Awaited<ReturnType<typeof prepareReferralUnfurlScale>>,
): Promise<void> {
  const limits = { batchSize: 1000, maxRows: 1000 }
  const seededAt = new Date(referral.sweepStartedAt).getTime()
  registerScenarioContract('dispatch-referral-crawl-due-page', {
    seededRows: { user_referral_program_links: 10004 },
    expectations: [{ kind: 'custom', name: 'dispatchReferralCrawlPage' }],
  })
  // The jobs are enqueued for real, so the crawl delay must not come from the network.
  await setTestRobotsTxtCache(referral.hostname, 'User-agent: *\nAllow: /')
  await runAndCapture(
    'dispatch-referral-crawl-due-page',
    async () => {
      const result = await dispatchReferralLinkCrawls({
        cursor: {
          // Eight days after the backlog's last success, so all of it is due again.
          sweepStartedAt: new Date(seededAt + 8 * 86_400_000).toISOString(),
          afterWork: { dueAt: referral.sweepStartedAt, id: referral.backlog[5000] },
        },
        limits,
      })
      if (result.count !== limits.maxRows || !result.hasMore)
        throw new Error(`Missing due-crawl page (count ${result.count})`)
    },
    undefined,
    'dispatchReferralLinkCrawls',
  )
  await deleteTestRobotsTxtCache(referral.hostname)

  const requestedAt = new Date(new Date(unfurl.dueAt).getTime() + 1).toISOString()
  registerScenarioContract('dispatch-referral-unfurl-due-page', {
    seededRows: { user_referral_program_links: 20014 },
    expectations: [{ kind: 'custom', name: 'dispatchReferralUnfurlPage' }],
  })
  await runAndCapture(
    'dispatch-referral-unfurl-due-page',
    async () => {
      const result = await dispatchUnfurlReferralLinks(
        { sweepStartedAt: requestedAt, after: { requestedAt, id: unfurl.backlog[5000] } },
        undefined,
        { limits },
      )
      if (result.count !== limits.maxRows || !result.hasMore)
        throw new Error(`Missing pending-unfurl page (count ${result.count})`)
    },
    undefined,
    'dispatchUnfurlReferralLinks',
  )
}
