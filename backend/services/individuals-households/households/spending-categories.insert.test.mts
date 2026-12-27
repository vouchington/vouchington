import {
  createTestUser,
  insertTestSpendingCategory,
  readStoredSpendingEntry,
} from '@voucha/test-helpers'
import { observeTestPostgresQueryPools } from '@voucha/test-helpers/postgres-query-pool-observer'
import { describe, expect, it } from 'vitest'
import { createHousehold } from './households.mts'
import { createHouseholdSpendingCategory } from './spending-categories.mts'

describe.each(['individual', 'household'] as const)('%s spending entries', owner => {
  it.each([
    [{}, 'monthly', null],
    [{ note: 'rent' }, 'monthly', 'rent'],
    [{ spending_frequency: 'annually' }, 'annually', null],
    [{ spending_frequency: 'annually', note: '' }, 'annually', ''],
  ] as const)('stores %j', async (fields, frequency, note) => {
    const user = await createTestUser()
    const householdId = owner === 'household' ? (await createHousehold(user)).id : undefined
    const topicId = await insertTestSpendingCategory({ createdById: user.id })
    const entry = await createHouseholdSpendingCategory(
      user,
      user,
      topicId,
      { amount: { amount: 1234, currency: 'usd' }, ...fields },
      householdId,
    )

    expect(await readStoredSpendingEntry(entry!.id)).toEqual({
      household_id: householdId ?? null,
      individual_id: owner === 'individual' ? user.individual_id : null,
      spending_category_topic_id: topicId,
      amount_minor_units: '1234',
      currency_code: 'usd',
      spending_frequency: frequency,
      note,
    })
  })
})

describe('household spending entry ownership', () => {
  it.each([
    ['the owner', true],
    ['someone else', false],
  ] as const)('checks %s on the primary', async (_who, isOwner) => {
    const owner = await createTestUser()
    const caller = isOwner ? owner : await createTestUser()
    const household = await createHousehold(owner)
    const topicId = await insertTestSpendingCategory({ createdById: owner.id })

    const { result, pools } = await observeTestPostgresQueryPools(
      '/* currentUserCanUpdateHousehold */',
      () =>
        createHouseholdSpendingCategory(
          caller,
          caller,
          topicId,
          { amount: { amount: 1234, currency: 'usd' }, note: 'rent' },
          household.id,
        ).catch((err: unknown) => err),
    )

    expect(result).toMatchObject(isOwner ? { note: 'rent' } : { status: 403 })
    expect(pools).toEqual(['write'])
  })
})
