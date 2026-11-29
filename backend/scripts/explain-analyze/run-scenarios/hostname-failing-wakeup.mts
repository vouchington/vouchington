import assert from 'node:assert/strict'
import { getCrawlHostnameCandidates } from '@services/crawls/hostname-dispatch-candidates'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import {
  FAILING_WAKEUP_BUCKET_DAYS,
  FAILING_WAKEUP_HOST_IDS,
  INELIGIBLE_FAILURES_PER_HOST,
  withHostnameFailingWakeupFixture,
} from '../seed-data/hostname-failing-wakeup.mts'

export async function runHostnameFailingWakeupScenario(sweepStartedAt: string): Promise<void> {
  const scenario = 'crawl-hostnames-failing-wakeup'
  const failingUrls = FAILING_WAKEUP_HOST_IDS.length * INELIGIBLE_FAILURES_PER_HOST + 1
  registerScenarioContract(scenario, {
    expectations: [
      { kind: 'usesIndexes', indexes: ['idx_url_crawl_states__hostname_failing'] },
      { kind: 'maxProcessedRows', relation: 'url_hostnames', max: 2 },
      { kind: 'maxProcessedRows', relation: 'url_crawl_states', max: failingUrls },
      // The failing probe checks eligibility by URL ID and has_url reads one URL per hostname.
      {
        kind: 'maxProcessedRows',
        relation: 'urls',
        max: failingUrls + FAILING_WAKEUP_HOST_IDS.length,
      },
      { kind: 'noSeqScan', relation: 'rss_feeds' },
      { kind: 'noSeqScan', relation: 'user_referral_program_links' },
    ],
  })
  await withHostnameFailingWakeupFixture(sweepStartedAt, () =>
    runAndCapture(scenario, async () => {
      const rows = await getCrawlHostnameCandidates(
        {
          sweepStartedAt,
          rangeLimit: 2,
          afterBucketDays: FAILING_WAKEUP_BUCKET_DAYS - 1,
          bucketDays: FAILING_WAKEUP_BUCKET_DAYS,
        },
        2,
      )
      assert.deepEqual(rows, [
        { id: FAILING_WAKEUP_HOST_IDS[0], has_url: true, is_due: false },
        { id: FAILING_WAKEUP_HOST_IDS[1], has_url: true, is_due: true },
      ])
    }),
  )
}
