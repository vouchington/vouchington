import assert from 'http-assert'
import type { PrivateUser } from '@services/users/types'
import { currentUserCanUpdateHousehold } from '../authorization.mts'
import { spendingFrequencyTypes } from '../types.mts'
import { getSpendingEntryOwnership } from './spending-categories-get.mts'

export function assertSpendingFrequency(frequency: string) {
  assert(
    Object.keys(spendingFrequencyTypes).includes(frequency),
    422,
    `spending_frequency must be one of: ${Object.keys(spendingFrequencyTypes)
      .map(x => spendingFrequencyTypes[x as keyof typeof spendingFrequencyTypes].slug)
      .join(', ')}`,
  )
}

export async function assertCanEditSpendingEntry(
  currentUser: PrivateUser,
  householdSpendingCategoryId: string,
) {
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
}
