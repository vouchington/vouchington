import { isCheckViolation } from '@vouchington/postgres'
import type { TransactionQuery } from '@data-stores/psql'
import createHttpError from 'http-errors'
import { lockActiveUserSubjectsForMutation } from '@services/user-deletions/active-user-mutation-lock'

/** Fences every user in ascending id order, deletion writer fences first. */
export async function lockActiveUserLifecyclesForMutation(
  query: TransactionQuery,
  userIds: readonly string[],
): Promise<void> {
  try {
    await lockActiveUserSubjectsForMutation(query, userIds)
  } catch (err) {
    if (isCheckViolation(err) || (err as { code?: string }).code === 'P0002')
      throw createHttpError(401, 'User not found')
    throw err
  }
}
