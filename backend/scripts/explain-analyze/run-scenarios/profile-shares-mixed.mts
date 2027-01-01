import { getUserShares } from '@services/follower-distributions/user-shares'
import { followerDistributionsWorkConfig } from '@services/follower-distributions/work-limits'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import assert from 'node:assert/strict'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture, seedUser } from '../run-support.mts'
import { seedUuid } from '../seed-data/common.mts'

export async function runMixedProfileScenario(): Promise<void> {
  registerScenarioContract('profile-shares-mixed', {
    expectations: [
      // One profile share and one older share for the continuation check.
      { kind: 'maxProcessedRows', relation: 'follower_distributions', max: 2 },
    ],
  })
  await followerDistributionsWorkConfig.waitForInitialization()
  const restore = overrideDynamicConfigFieldsForTest(followerDistributionsWorkConfig, {
    shares_page_scan_limit: 1,
  })
  try {
    await runAndCapture('profile-shares-mixed', async () => {
      const page = await getUserShares(seedUser, seedUuid(10_002, '01'), { limit: 25 })
      assert.equal(page.results.length, 1)
      assert.equal(page.page_info.has_next_page, true)
    })
  } finally {
    restore()
  }
}
