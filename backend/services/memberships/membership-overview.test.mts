import { describe, expect, it, onTestFinished } from 'vitest'
import { createTestMembership, createTestUser } from '@voucha/test-helpers'
import { observePostgresReadRoutingForTest } from '@voucha/test-helpers/postgres-read-routing'
import { getMembershipOverview } from './membership-overview.mts'

describe('getMembershipOverview', () => {
  it('reads the entire checkout overview on the primary and restores replica reads on ordinary visits', async () => {
    const user = await createTestUser()
    await createTestMembership({ user_id: user.id, plan: 'plus' })
    const routing = await observePostgresReadRoutingForTest()
    onTestFinished(() => routing.close())

    const confirmed = await routing.run(() =>
      getMembershipOverview(user.id, { afterCheckout: true }),
    )
    expect(confirmed.membership?.plan).toBe('plus')
    expect(confirmed.sources).toHaveLength(1)
    const primaryReads = routing.primaryAcquisitions()
    expect(primaryReads).toBeGreaterThan(0)
    expect(routing.replicaAcquisitions()).toBe(0)

    const ordinary = await routing.run(() => getMembershipOverview(user.id))
    expect(ordinary.membership?.plan).toBe('plus')
    expect(routing.replicaAcquisitions()).toBeGreaterThan(0)
    expect(routing.primaryAcquisitions()).toBe(primaryReads)
  })
})
