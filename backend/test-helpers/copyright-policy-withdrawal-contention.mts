import { beginTransaction, read } from '@data-stores/psql'
import type { PrivateUser } from '../services/users/types.mts'
import sql from 'sql-template-strings'
import { withdrawCopyrightJurisdictionPolicyApproval } from '../services/copyright-notices/jurisdiction-policy.mts'
import { withTestOwnedPostgresWait } from './postgres-client-lock-observer.mts'
import { getTestPostgresBackendProcessId } from './postgres-lock-wait.mts'

export async function readOwnedPolicyWithdrawals(approvalId: string) {
  const { rows } = await read<{ id: string }>(sql`
    /* readOwnedPolicyWithdrawals */
    SELECT id FROM copyright_jurisdiction_policy_withdrawals
    WHERE copyright_jurisdiction_policy_approval_id = ${approvalId}
  `)
  return rows
}

/** Real uncommitted withdrawal blocks production withdrawal on the unique index until rollback. */
export async function exercisePolicyWithdrawalReservation(
  administrator: PrivateUser,
  approvalId: string,
) {
  await using reservation = await beginTransaction()
  const { rows } = await reservation<{ id: string; approval_id: string }>(sql`
    /* reserveOwnedPolicyWithdrawal */
    INSERT INTO copyright_jurisdiction_policy_withdrawals (
      copyright_jurisdiction_policy_approval_id, withdrawn_by_id
    ) VALUES (${approvalId}, ${administrator.id})
    RETURNING id, copyright_jurisdiction_policy_approval_id AS approval_id
  `)
  const reserved = rows[0]
  if (!reserved) throw new Error('Native reservation returned no receipt')
  const holderProcessId = await getTestPostgresBackendProcessId(reservation)
  const withdrawal = await withTestOwnedPostgresWait(
    {
      holderProcessId,
      pool: 'write',
      lock: { kind: 'transaction' },
      queryMarker: '/* withdrawCopyrightJurisdictionPolicyApproval */',
      releaseHolder: () => reservation.rollback(),
    },
    async waitForLock => {
      const production = withdrawCopyrightJurisdictionPolicyApproval(administrator, approvalId)
      await waitForLock(production)
      await reservation.rollback()
      return production
    },
  )
  return { reserved, withdrawal, rows: await readOwnedPolicyWithdrawals(approvalId) }
}
