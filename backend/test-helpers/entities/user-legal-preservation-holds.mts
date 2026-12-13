import { beginTransaction, read, type QueryExecutor } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { v7 as uuidv7 } from 'uuid'
import { onTestFinished } from 'vitest'
import { decryptSecret, encryptSecret } from '@modules/token-secrets'
import type { getUserPreservationHoldState } from '../../services/users/preservation-holds.mts'

type UserPreservationHold = Awaited<
  ReturnType<typeof getUserPreservationHoldState>
>['holds'][number]

/** Keep an owned hold within the caller's rollback-only partition guard test. */
export async function insertPreservationHoldInTransactionForTest(
  query: QueryExecutor,
  accountUserId: string,
): Promise<void> {
  await query(sql`/* insertPreservationHoldInTransactionForTest */
    INSERT INTO user_legal_preservation_holds
      (account_user_id, placed_by_id, reference_ciphertext)
    VALUES (${accountUserId}, ${accountUserId}, 'synthetic partition hold')`)
}

/** Seeds an encrypted hold and its ordinary account-clock propagation signal for consumer tests. */
export async function createTestPreservationHold(
  accountUserId: string,
  placedById: string,
  reference: string,
): Promise<{ placed_at: Date }> {
  const id = uuidv7()
  onTestFinished(() => releasePreservationHoldForTest(id, placedById))
  const ciphertext = encryptSecret(reference, `user-legal-preservation-hold:${id}`)
  await using query = await beginTransaction()
  const { rows } = await query<{ created_at: Date }>(sql`/* createTestPreservationHold */
    INSERT INTO user_legal_preservation_holds
      (id, account_user_id, placed_by_id, reference_ciphertext)
    VALUES (${id}, ${accountUserId}, ${placedById}, ${ciphertext}) RETURNING created_at`)
  await query(sql`/* markTestPreservationHoldClockPending */
    UPDATE retained_user_identities identity
    SET is_copyright_case_clock_sync_pending = EXISTS (
      SELECT 1 FROM copyright_notice_party_identities party WHERE party.account_user_id=identity.id)
    WHERE identity.id=${accountUserId}`)
  await query.commit()
  return { placed_at: rows[0]!.created_at }
}

/** Inserts a hold directly so schema tests can exercise constraints the service never violates. */
export async function insertPreservationHoldForTest(
  accountUserId: string,
  placedById: string,
  referenceCiphertext = 'cipher',
): Promise<string> {
  await using query = await beginTransaction()
  const { rows } = await query<{ id: string }>(sql`/* insertTestPreservationHold */
    INSERT INTO user_legal_preservation_holds (account_user_id, placed_by_id, reference_ciphertext)
    VALUES (${accountUserId}, ${placedById}, ${referenceCiphertext}) RETURNING id`)
  const id = rows[0]!.id
  onTestFinished(() => releasePreservationHoldForTest(id, placedById))
  await query.commit()
  return id
}

/**
 * Closes whatever holds a test left open on its own accounts, so a partition guard probe in the
 * shared database does not see an active hold on a case party that no later test owns.
 */
export async function releaseOpenPreservationHoldsForTest(
  accountUserIds: readonly string[],
  releasedById: string,
): Promise<void> {
  await using query = await beginTransaction()
  await query(sql`/* releaseOpenTestPreservationHolds */
    UPDATE user_legal_preservation_holds
    SET released_at = CURRENT_TIMESTAMP, released_by_id = ${releasedById}
    WHERE account_user_id = ANY(${accountUserIds}) AND released_at IS NULL`)
  await query.commit()
}

export async function releasePreservationHoldForTest(
  holdId: string,
  releasedById: string,
): Promise<void> {
  await using query = await beginTransaction()
  await query(sql`/* releaseTestPreservationHold */
    UPDATE user_legal_preservation_holds
    SET released_at = CURRENT_TIMESTAMP, released_by_id = ${releasedById}
    WHERE id = ${holdId} AND released_at IS NULL`)
  await query.commit()
}

/** Releases a hold at a chosen time so retention windows can be tested without waiting. */
export async function releasePreservationHoldAtForTest(
  holdId: string,
  releasedById: string,
  releasedAt: Date,
): Promise<void> {
  await using query = await beginTransaction()
  await query(sql`/* releaseTestPreservationHoldAt */
    UPDATE user_legal_preservation_holds
    SET released_at = ${releasedAt}, released_by_id = ${releasedById} WHERE id = ${holdId}`)
  await query.commit()
}

export async function stampPreservationHoldReleasedAtOnlyForTest(holdId: string): Promise<void> {
  await using query = await beginTransaction()
  await query(sql`/* stampTestPreservationHoldReleasedAtOnly */
    UPDATE user_legal_preservation_holds SET released_at = CURRENT_TIMESTAMP WHERE id = ${holdId}`)
  await query.commit()
}

export async function reopenPreservationHoldForTest(holdId: string): Promise<void> {
  await using query = await beginTransaction()
  await query(sql`/* reopenTestPreservationHold */
    UPDATE user_legal_preservation_holds
    SET released_at = NULL, released_by_id = NULL WHERE id = ${holdId}`)
  await query.commit()
}

export async function replacePreservationHoldCiphertextForTest(
  holdId: string,
  referenceCiphertext: string,
): Promise<void> {
  await using query = await beginTransaction()
  await query(sql`/* replaceTestPreservationHoldCiphertext */
    UPDATE user_legal_preservation_holds
    SET reference_ciphertext = ${referenceCiphertext} WHERE id = ${holdId}`)
  await query.commit()
}

export async function deletePreservationHoldForTest(holdId: string): Promise<void> {
  await using query = await beginTransaction()
  await query(sql`/* deleteTestPreservationHold */
    DELETE FROM user_legal_preservation_holds WHERE id = ${holdId}`)
  await query.commit()
}

export async function readPreservationHoldsForTest(
  userId: string,
): Promise<UserPreservationHold[]> {
  const { rows } = await read<{
    id: string
    account_user_id: string
    placed_by_id: string
    reference_ciphertext: string
    released_at: Date | null
    released_by_id: string | null
    created_at: Date
  }>(
    sql`/* readPreservationHoldsForTest */
    SELECT id, account_user_id, placed_by_id, reference_ciphertext,
      released_at, released_by_id, created_at
    FROM user_legal_preservation_holds
    WHERE account_user_id = ${userId}
    ORDER BY id DESC
  `,
  )
  return rows.map(row => ({
    id: row.id,
    account_user_id: row.account_user_id,
    reference: decryptSecret(row.reference_ciphertext, `user-legal-preservation-hold:${row.id}`),
    placed_by_id: row.placed_by_id,
    placed_at: row.created_at,
    released_by_id: row.released_by_id,
    released_at: row.released_at,
  }))
}
