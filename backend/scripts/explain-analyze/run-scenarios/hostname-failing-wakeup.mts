import assert from 'node:assert/strict'
import { dispatchCrawlHostnames } from '@services/crawls/dispatch-crawl-hostnames'
import { HOSTNAME_FAILING_PROBE_PAGE_SIZE } from '@services/crawls/hostname-dispatch-candidates'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import {
  FAILING_WAKEUP_BUCKET_DAYS,
  FAILING_WAKEUP_HOST_IDS,
  withHostnameFailingWakeupFixture,
} from '../seed-data/hostname-failing-wakeup.mts'

type Cursor = NonNullable<Parameters<typeof dispatchCrawlHostnames>[0]>

export async function runHostnameFailingWakeupScenario(sweepStartedAt: string): Promise<void> {
  const scenario = 'crawl-hostnames-failing-wakeup'
  const failingUrls = FAILING_WAKEUP_HOST_IDS.length * HOSTNAME_FAILING_PROBE_PAGE_SIZE
  registerScenarioContract(scenario, {
    expectations: [
      { kind: 'usesIndexes', indexes: ['idx_url_crawl_states__hostname_failing'] },
      { kind: 'maxProcessedRows', relation: 'url_hostnames', max: 2 },
      { kind: 'maxProcessedRows', relation: 'url_crawl_states', max: failingUrls },
      {
        kind: 'maxBitmapIndexRows',
        max: failingUrls,
      },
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
    runAndCapture(
      scenario,
      async () => {
        let cursor: Cursor = {
          sweepStartedAt,
          rangeLimit: 2,
          afterBucketDays: FAILING_WAKEUP_BUCKET_DAYS - 1,
          bucketDays: FAILING_WAKEUP_BUCKET_DAYS,
        }
        const save = async (next: Cursor) => {
          cursor = next
        }
        const position = () => [cursor.afterId, cursor.failingProbe?.hostnameId]
        assert.deepEqual(await dispatchCrawlHostnames(cursor, save, 2), { count: 0, hasMore: true })
        assert.deepEqual(position(), [undefined, FAILING_WAKEUP_HOST_IDS[0]])

        assert.deepEqual(await dispatchCrawlHostnames(cursor, save, 1), { count: 0, hasMore: true })
        assert.deepEqual(position(), [FAILING_WAKEUP_HOST_IDS[0], undefined])

        assert.deepEqual(await dispatchCrawlHostnames(cursor, save, 1), { count: 0, hasMore: true })
        assert.deepEqual(position(), [FAILING_WAKEUP_HOST_IDS[0], FAILING_WAKEUP_HOST_IDS[1]])

        assert.deepEqual(await dispatchCrawlHostnames(cursor, save, 1), { count: 1, hasMore: true })
        assert.deepEqual(position(), [FAILING_WAKEUP_HOST_IDS[1], undefined])
      },
      undefined,
      'dispatchCrawlHostnames',
    ),
  )
}
