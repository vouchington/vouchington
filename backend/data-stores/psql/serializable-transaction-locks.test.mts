import { describe, expect, it } from 'vitest'
import { createTestUserDirect } from '@voucha/test-helpers'
import { readTransactionPlannerState } from '../../test-helpers/data-stores/psql/serializable-transaction-locks.mts'

describe('serializable transaction planner settings', () => {
  it.each(['serializable', 'bounded serializable'] as const)(
    'a %s transaction reads the user through the index without a relation lock',
    async kind => {
      const user = await createTestUserDirect()
      const { userSireadLockTypes, ...settings } = await readTransactionPlannerState(kind, user.id)
      expect(settings).toEqual({ enableSeqscan: 'off', planCacheMode: 'force_custom_plan' })
      // PostgreSQL may take the heap SIREAD lock on the user's page instead of its tuple, and
      // which one it takes varies between runs. Either granularity is an index read. A relation
      // lock means a sequential scan, which is what these settings prevent.
      expect(userSireadLockTypes.length).toBeGreaterThan(0)
      expect(userSireadLockTypes).not.toContain('relation')
    },
  )

  it('leaves read committed transactions on the default planner', async () => {
    const user = await createTestUserDirect()
    const state = await readTransactionPlannerState('read committed', user.id)
    expect(state).toEqual({
      enableSeqscan: 'on',
      planCacheMode: 'auto',
      userSireadLockTypes: [],
    })
  })
})
