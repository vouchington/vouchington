import { beginTransaction } from '../../backend/data-stores/psql/index.mts'
import { copyrightConfig } from '../../backend/services/copyright-notices/config.mts'
import { withdrawCopyrightJurisdictionPolicyApproval } from '../../backend/services/copyright-notices/jurisdiction-policy.mts'
import {
  approveJurisdictionPolicy,
  createTerritorialUsers,
} from '../../backend/test-helpers/services/copyright-notices/territorial-routes.mts'

// Both public pages read the global approval set. Hold the exclusive lock across
// navigation so no worker can open intake between the two server renders.
export async function keepEuIntakeClosed(cleanup: AsyncDisposableStack) {
  const lock = cleanup.use(await beginTransaction())
  await lock("/* blockedEuIntake */ SELECT pg_advisory_xact_lock(hashtext('playwright:eu-intake'))")
}

export async function approveEuIntake(cleanup: AsyncDisposableStack) {
  const actors = await createTerritorialUsers()
  // Approved cases can overlap. LIFO cleanup withdraws our version before unlocking.
  const lock = cleanup.use(await beginTransaction())
  await lock(
    "/* approvedEuIntake */ SELECT pg_advisory_xact_lock_shared(hashtext('playwright:eu-intake'))",
  )
  // EU redress is off at launch. Left on once set: cases run in parallel and share the switch.
  await copyrightConfig.waitForInitialization()
  await copyrightConfig.setFields({ euRedress: true })
  const approval = await approveJurisdictionPolicy(actors.administrator, 'eu_dsa')
  cleanup.defer(async () => {
    await withdrawCopyrightJurisdictionPolicyApproval(actors.administrator, approval.id)
  })
  return actors
}
