import { invalidate } from '@services/entity-cache/invalidate'
import { beginTransaction, registerPostCommitAction, type QueryExecutor } from '@data-stores/psql'
import { recordMembershipEntitlementEffects } from './entitlement-effects.mts'
import sql from 'sql-template-strings'
import {
  buildMembershipChangesInsert,
  type MembershipChangeInput,
} from './membership-change-statements.mts'

export type { MembershipChangeInput } from './membership-change-statements.mts'

export class DuplicateStripeMembershipEventError extends Error {
  constructor() {
    super('Stripe event already recorded for a membership change')
  }
}

type MembershipChangeOptions = {
  ignoreDuplicateStripeEvent?: boolean
  query?: QueryExecutor
}

export async function recordMembershipChange(
  options: MembershipChangeInput & MembershipChangeOptions,
): Promise<boolean> {
  const { ignoreDuplicateStripeEvent, query, ...change } = options
  const [recorded] = await recordMembershipChanges([change], { ignoreDuplicateStripeEvent, query })
  return recorded!
}

/** Returns one insertion result per input row; ignored Stripe replays return false. */
export async function recordMembershipChanges(
  changes: readonly MembershipChangeInput[],
  options: MembershipChangeOptions = {},
): Promise<boolean[]> {
  if (changes.length === 0) return []
  if (!options.query) {
    await using query = await beginTransaction()
    const result = await recordMembershipChanges(changes, { ...options, query })
    await query.commit()
    return result
  }

  const run = options.query
  const statement = buildMembershipChangesInsert(changes, options.ignoreDuplicateStripeEvent)
  const { rows } = await run<{
    id: string
    user_id: string
    position: number
  }>(statement)
  if (rows.length === 0) return changes.map(() => false)

  await run(sql`/* recordMembershipRefundAttributions */
    SELECT fn_record_membership_refund_attributions(${rows.map(row => row.id)}::uuid[])`)
  await recordMembershipEntitlementEffects(
    rows.map(row => ({ membershipChangeId: row.id, userId: row.user_id })),
    run,
  )

  registerPostCommitAction(run, () => invalidate.users(...rows.map(row => row.user_id)))
  const insertedPositions = new Set(rows.map(row => row.position))
  return changes.map((_, index) => insertedPositions.has(index + 1))
}
