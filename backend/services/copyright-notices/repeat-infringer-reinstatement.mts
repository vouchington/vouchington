import { beginTransaction } from '@data-stores/psql'
import assert from 'http-assert'
import sql from 'sql-template-strings'
import { encryptSecret } from '@modules/token-secrets'
import { isAdminUser } from '@services/users/authorization'
import type { PrivateUser } from '@services/users/types'

export async function recordCopyrightRepeatInfringerReinstatement(
  input: {
    currentUser: PrivateUser
    accountUserId: string
    rationale: string
    recordedAt: Date
  },
  transactionOptions: Parameters<typeof beginTransaction>[0] = {},
): Promise<{ account_user_id: string; outcome: 'reinstatement' }> {
  assert(isAdminUser(input.currentUser), 403, 'Forbidden')
  assert(input.rationale.trim() && input.rationale.length <= 10_000, 422, 'rationale is required')
  await using transaction = await beginTransaction(transactionOptions)
  const rationaleCiphertext = encryptSecret(
    input.rationale,
    `copyright-repeat-infringer-reinstatement:${input.accountUserId}:${input.recordedAt.toISOString()}`,
  )
  const { rows: decisions } = await transaction<{ id: string }>(sql`
    /* recordCopyrightRepeatInfringerReinstatement:decision */
    INSERT INTO copyright_repeat_infringer_reviews (
      account_user_id, opened_at, outcome, outcome_at, outcome_by_id, rationale_ciphertext
    )
    SELECT account_user_id, ${input.recordedAt}, 'reinstatement', ${input.recordedAt},
      ${input.currentUser.id}, ${rationaleCiphertext}
    FROM copyright_repeat_infringer_account_states
    WHERE account_user_id = ${input.accountUserId} AND is_termination_in_effect
    RETURNING id
  `)
  const decision = decisions[0]
  assert(decision, 409, 'Copyright termination is not in effect')
  const { rowCount } = await transaction(sql`
    /* recordCopyrightRepeatInfringerReinstatement:current */
    UPDATE copyright_repeat_infringer_account_states
    SET is_termination_in_effect = false, current_outcome = 'reinstatement',
      current_outcome_at = ${input.recordedAt}, current_outcome_by_id = ${input.currentUser.id},
      current_outcome_rationale_ciphertext = ${rationaleCiphertext},
      current_decided_review_identity_id = ${decision.id},
      effective_termination_review_identity_id = NULL,
      effective_termination_decided_at = NULL,
      effective_termination_decided_by_id = NULL, effective_termination_rationale_ciphertext = NULL
    WHERE account_user_id = ${input.accountUserId} AND is_termination_in_effect
  `)
  assert(rowCount === 1, 409, 'Copyright termination is not in effect')
  await transaction.commit()
  return { account_user_id: input.accountUserId, outcome: 'reinstatement' }
}
