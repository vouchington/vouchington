import { isCheckViolation } from '@vouchington/postgres'
import type { QueryExecutor } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { InvalidMembershipGrantUserError } from './create-source.mts'

export async function lockMembershipUser(
  userId: string,
  query: QueryExecutor,
  mapMissingToInvalidGrant = false,
): Promise<void> {
  try {
    // lock-reason: prevents: attaching a membership during account erasure; writer: account deletion.
    await query(
      sql`/* lockMembershipUser:active */ SELECT fn_lock_active_user_for_mutation(${userId})`,
    )
  } catch (err) {
    if (mapMissingToInvalidGrant && isInvalidGrantTargetPostgresError(err)) {
      throw new InvalidMembershipGrantUserError()
    }
    throw err
  }
}

function isInvalidGrantTargetPostgresError(error: unknown): boolean {
  if (isCheckViolation(error)) return true
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P0002'
}
