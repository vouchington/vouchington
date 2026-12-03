import { retryPostgresDeadlock } from '@data-stores/psql/retry-deadlock'
import { isActiveDataRequest } from './derive-status.mts'
import type { UserDataRequest } from './types.mts'
import { createDataRequest } from './create.mts'
import { readLatestDataRequest } from './get.mts'

type PostgresError = {
  code?: string
  constraint?: string
}

type CreateDataRequestOrConflictResult =
  | { type: 'created'; request: UserDataRequest }
  | { type: 'conflict'; existing: UserDataRequest | null }

export async function createDataRequestOrConflict(
  userId: string,
  requestedById: string,
): Promise<CreateDataRequestOrConflictResult> {
  const existing = await readLatestDataRequest(userId, requestedById)
  if (existing && isActiveDataRequest(existing)) {
    return { type: 'conflict', existing }
  }

  try {
    const request = await retryPostgresDeadlock(() => createDataRequest(userId, requestedById))
    return { type: 'created', request }
  } catch (err) {
    if (isActiveRequestUniqueViolation(err)) {
      // Intentional extra read after the write race so API callers can return the
      // current active request metadata in a 409 response.
      const racedExisting = await readLatestDataRequest(userId, requestedById)
      return {
        type: 'conflict',
        existing: racedExisting && isActiveDataRequest(racedExisting) ? racedExisting : null,
      }
    }
    throw err
  }
}

function isActiveRequestUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const pgError = error as PostgresError
  return pgError.code === '23505' && pgError.constraint === 'active_user_data_request_claims_pkey'
}
