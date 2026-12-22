import {
  currentUserCanEditUsersSpendingCategories,
  currentUserCanUpdateHousehold,
} from '../authorization.mts'
import { spendingFrequencyTypes } from '../types.mts'
import { getOrCreateIndividual } from '../individuals/individuals.mts'
import {
  getHouseholdSpendingCategoryById,
  getSpendingEntryOwnership,
} from './spending-categories-get.mts'
import { beginTransaction, write } from '@data-stores/psql'
import assert from 'http-assert'
import type { PrivateUser } from '@services/users/types'
import { isMoney, type Money } from '@ts-shared/money'
import { assertUserReferenceTopicExists } from '@services/topics/user-reference-topic-validation'
type SpendingCategoryData = {
  amount: Money
  spending_frequency?: 'monthly' | 'annually'
  note?: string
}
type UpdateSpendingCategoryData = {
  amount?: Money
  spending_frequency?: 'monthly' | 'annually'
  note?: string | null
}
export async function createHouseholdSpendingCategory(
  currentUser: PrivateUser | null,
  user: PrivateUser,
  spendingCategoryId: string,
  data: SpendingCategoryData,
  householdId?: string,
) {
  assert(currentUser, 401)
  assert(isMoney(data.amount), 422, 'amount is required and must be valid money')
  if (householdId) {
    assert(await currentUserCanUpdateHousehold(currentUser, householdId), 403)
  } else {
    assert(currentUserCanEditUsersSpendingCategories(currentUser, user.id), 403)
  }
  await assertUserReferenceTopicExists(
    spendingCategoryId,
    'spending_category',
    'Invalid spending_category_topic_id',
  )
  const individualId = householdId ? null : (await getOrCreateIndividual(user)).id
  if (typeof data.spending_frequency === 'string') {
    assert(
      Object.keys(spendingFrequencyTypes).includes(data.spending_frequency),
      422,
      `spending_frequency must be one of: ${Object.keys(spendingFrequencyTypes)
        .map(x => spendingFrequencyTypes[x as keyof typeof spendingFrequencyTypes].slug)
        .join(', ')}`,
    )
  }
  let rows: { id: string }[]
  try {
    await using query = await beginTransaction()
    ;({ rows } = await write<{ id: string }>(
      `/* createHouseholdSpendingCategory */
      INSERT INTO spending_entries (
        household_id, individual_id, spending_category_topic_id, amount_minor_units,
        currency_code, spending_frequency, note
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      RETURNING id
    `,
      [
        householdId || null,
        individualId,
        spendingCategoryId,
        data.amount.amount,
        data.amount.currency,
        data.spending_frequency ?? 'monthly',
        data.note ?? null,
      ],
      { query },
    ))
    await query.commit()
  } catch (err) {
    const pgError = err as { code?: string; constraint?: string }
    if (pgError.code === '23503') {
      if (pgError.constraint?.includes('household_id')) {
        assert(false, 422, 'Invalid household_id')
      }
      if (pgError.constraint === 'spending_entries_spending_category_topic_id_fkey') {
        assert(false, 404, 'Topic not found')
      }
      assert(false, 422, 'Invalid spending_category_topic_id')
    }
    throw err
  }
  return getHouseholdSpendingCategoryById(currentUser, user, rows[0].id, {
    readOnly: false,
    ...(individualId ? { individual_id: individualId } : {}),
  })
}
export async function updateHouseholdSpendingCategoryById(
  currentUser: PrivateUser | null,
  user: PrivateUser,
  householdSpendingCategoryId: string,
  data: UpdateSpendingCategoryData,
) {
  assert(currentUser, 401)
  const sets: string[] = []
  const values: unknown[] = []

  if (data.spending_frequency !== undefined) {
    assert(
      Object.keys(spendingFrequencyTypes).includes(data.spending_frequency),
      422,
      `spending_frequency must be one of: ${Object.keys(spendingFrequencyTypes)
        .map(x => spendingFrequencyTypes[x as keyof typeof spendingFrequencyTypes].slug)
        .join(', ')}`,
    )
    sets.push(`spending_frequency = $${values.push(data.spending_frequency)}`)
  }

  if (data.amount !== undefined) {
    assert(isMoney(data.amount), 422, 'amount must be valid money')
    sets.push(`amount_minor_units = $${values.push(data.amount.amount)}`)
    sets.push(`currency_code = $${values.push(data.amount.currency)}`)
  }

  if (data.note !== undefined) {
    sets.push(`note = $${values.push(data.note || null)}`)
  }

  assert(sets.length > 0, 422, 'No valid fields provided')

  const ownership = await getSpendingEntryOwnership(householdSpendingCategoryId)
  assert(ownership, 404, 'Not found')

  if (ownership.household_id) {
    assert(await currentUserCanUpdateHousehold(currentUser, ownership.household_id), 403)
  } else {
    assert(
      currentUser.roles.includes('administrator') ||
        ownership.individual_id === currentUser.individual_id,
      403,
    )
  }

  const query = `/* updateHouseholdSpendingCategoryById */
    UPDATE spending_entries
    SET ${sets.join(', ')}
    WHERE id = $${values.push(householdSpendingCategoryId)}
    RETURNING id
  `

  const { rows } = await write<{ id: string }>(query, values)
  assert(rows[0], 404, 'Not found')
  return getHouseholdSpendingCategoryById(currentUser, user, rows[0].id, { readOnly: false })
}

export async function deleteHouseholdSpendingCategoryById(
  currentUser: PrivateUser | null,
  householdSpendingCategoryId: string,
) {
  assert(currentUser, 401)

  const ownership = await getSpendingEntryOwnership(householdSpendingCategoryId)
  assert(ownership, 404, 'Not found')

  if (ownership.household_id) {
    assert(await currentUserCanUpdateHousehold(currentUser, ownership.household_id), 403)
  } else {
    assert(
      currentUser.roles.includes('administrator') ||
        ownership.individual_id === currentUser.individual_id,
      403,
    )
  }

  const { rows } = await write(
    `/* deleteHouseholdSpendingCategoryById */
    DELETE FROM spending_entries
    WHERE id = $1
    RETURNING id
    `,
    [householdSpendingCategoryId],
  )
  assert(rows[0], 404, 'Not found')
  return rows[0]
}
