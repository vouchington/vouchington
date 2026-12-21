import { afterEach, describe, expect, it, vi } from 'vitest'
import { readPool, writePool } from '@data-stores/psql'
import { createTestMembership, createTestUser } from '@voucha/test-helpers'
import { getMembershipOverview } from './membership-overview.mts'

describe('getMembershipOverview', () => {
  afterEach(() => vi.restoreAllMocks())

  it('reads the entire checkout overview on the primary and restores replica reads on ordinary visits', async () => {
    const user = await createTestUser()
    await createTestMembership({ user_id: user.id, plan: 'plus' })
    const replica = vi.spyOn(readPool, 'connect')
    const primary = vi.spyOn(writePool, 'connect')

    const confirmed = await getMembershipOverview(user.id, { afterCheckout: true })
    expect(confirmed.membership?.plan).toBe('plus')
    expect(confirmed.sources).toHaveLength(1)
    expect(primary).toHaveBeenCalled()
    expect(replica).not.toHaveBeenCalled()

    primary.mockClear()
    const ordinary = await getMembershipOverview(user.id)
    expect(ordinary.membership?.plan).toBe('plus')
    expect(replica).toHaveBeenCalled()
    expect(primary).not.toHaveBeenCalled()
  })
})
