import { read } from '@data-stores/psql'
import { createTestUser, insertTestSpendingCategory } from '@voucha/test-helpers'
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

    const { rows } = await read(
      `/* readStoredSpendingEntry */
       SELECT household_id, individual_id, spending_category_topic_id, amount_minor_units::int,
              currency_code, spending_frequency, note
       FROM spending_entries WHERE id = $1`,
      [entry!.id],
      { readOnly: false },
    )
    expect(rows).toEqual([
      {
        household_id: householdId ?? null,
        individual_id: owner === 'individual' ? user.individual_id : null,
        spending_category_topic_id: topicId,
        amount_minor_units: 1234,
        currency_code: 'usd',
        spending_frequency: frequency,
        note,
      },
    ])
  })
})
