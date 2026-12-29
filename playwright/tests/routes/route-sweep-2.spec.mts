import { assertPersonaBatch, seedSweep, sweepBatches } from '../../helpers/route-sweep/define.mts'
import { protectPlaywrightHookTimeouts, test } from '../../helpers/test.mts'

test.beforeAll(async () => {
  protectPlaywrightHookTimeouts(test.info())
  await seedSweep()
})

for (const { title, persona, batch } of sweepBatches(import.meta.filename)) {
  test(title, async ({ page }) => {
    await assertPersonaBatch(page, persona, batch)
  })
}
