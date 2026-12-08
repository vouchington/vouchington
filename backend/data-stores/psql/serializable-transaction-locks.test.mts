import { describe, expect, it } from 'vitest'
import { createTestUserDirect } from '@voucha/test-helpers'
import { readTransactionPlannerState } from '../../test-helpers/data-stores/psql/serializable-transaction-locks.mts'

describe('serializable transaction planner settings', () => {
  it.each(['serializable', 'bounded serializable'] as const)(
    'a %s transaction locks only the user row it reads',
    async kind => {
      const user = await createTestUserDirect()
      const state = await readTransactionPlannerState(kind, user.id)
      expect(state).toEqual({
        enableSeqscan: 'off',
        planCacheMode: 'force_custom_plan',
        userSireadLockTypes: ['tuple'],
      })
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
