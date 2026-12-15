import { crawlStateLane } from '../crawl-state-indexes.mts'
import { withRollbackFixture } from './rollback-fixture.mts'
import assert from 'node:assert/strict'
import { dispatchCrawlHostnames } from '@services/crawls/dispatch-crawl-hostnames'
import { crawlDispatchConfig, crawlWorkMaxValues } from '@services/crawls/work-limits'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import {
  FAILING_WAKEUP_BUCKET_DAYS,
  FAILING_WAKEUP_HOST_IDS,
  seedHostnameFailingWakeup,
  analyzeFailingWakeupTables,
} from '../seed-data/hostname-failing-wakeup.mts'

type Cursor = NonNullable<Parameters<typeof dispatchCrawlHostnames>[0]>

export async function runHostnameFailingWakeupScenario(sweepStartedAt: string): Promise<void> {
  const scenario = 'crawl-hostnames-failing-wakeup'
  const failingUrls = FAILING_WAKEUP_HOST_IDS.length * crawlWorkMaxValues.hostnameFailingProbeSize
  registerScenarioContract(scenario, {
    expectations: [
      crawlStateLane('failing'),
      { kind: 'usesIndexes', indexes: ['idx_url_crawl_states__hostname_failing'] },
      { kind: 'maxProcessedRows', relation: 'url_hostnames', max: 2 },
      { kind: 'maxProcessedRows', relation: 'url_crawl_states', max: failingUrls },
      { kind: 'maxBitmapIndexRows', max: 0 },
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
  await crawlDispatchConfig.waitForInitialization()
  const restore = overrideDynamicConfigFieldsForTest(crawlDispatchConfig, {
    hostname_failing_probe_size: crawlWorkMaxValues.hostnameFailingProbeSize,
  })
  try {
    await withRollbackFixture(async () => {
      await seedHostnameFailingWakeup(sweepStartedAt)
      await runAndCapture(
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
          assert.deepEqual(await dispatchCrawlHostnames(cursor, save, 2), {
            count: 0,
            hasMore: true,
          })
          assert.deepEqual(position(), [undefined, FAILING_WAKEUP_HOST_IDS[0]])

          assert.deepEqual(await dispatchCrawlHostnames(cursor, save, 1), {
            count: 0,
            hasMore: true,
          })
          assert.deepEqual(position(), [FAILING_WAKEUP_HOST_IDS[0], undefined])

          assert.deepEqual(await dispatchCrawlHostnames(cursor, save, 1), {
            count: 0,
            hasMore: true,
          })
          assert.deepEqual(position(), [FAILING_WAKEUP_HOST_IDS[0], FAILING_WAKEUP_HOST_IDS[1]])

          assert.deepEqual(await dispatchCrawlHostnames(cursor, save, 1), {
            count: 1,
            hasMore: true,
          })
          assert.deepEqual(position(), [FAILING_WAKEUP_HOST_IDS[1], undefined])
        },
        undefined,
        'dispatchCrawlHostnames',
      )
    })
  } finally {
    restore()
    await analyzeFailingWakeupTables()
  }
}
