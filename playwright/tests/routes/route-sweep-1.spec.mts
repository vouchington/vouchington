import { assertPersonaBatch, seedSweep, sweepBatches } from '../../helpers/route-sweep/define.mts'
import { test } from '../../helpers/test.mts'

test.beforeAll(seedSweep)

for (const { title, persona, batch } of sweepBatches(1)) {
  test(title, async ({ page }) => {
    await assertPersonaBatch(page, persona, batch)
  })
}
