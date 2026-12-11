import type { PrivateUser } from '@services/users/types'
import { isAdminUser } from '@services/users/authorization'
import assert from 'http-assert'
import { lockPostForProof } from './proof-access.mts'
import { runPostProofTransaction } from './proof-transaction.mts'

export async function placePostProofLegalHold(
  currentUser: PrivateUser,
  postId: string,
  caseReference: string,
) {
  assert(isAdminUser(currentUser), 403, 'Forbidden')
  assert(
    typeof caseReference === 'string' &&
      caseReference.trim().length > 0 &&
      caseReference.trim().length <= 500,
    422,
    'Case reference is required',
  )
  await runPostProofTransaction(async ({ query }) => {
    await lockPostForProof(query, postId)
    const { rowCount } = await query(
      `/* placePostProofLegalHold */
      INSERT INTO post_proof_legal_holds (post_id, placed_by_id, case_reference)
      VALUES ($1, $2, $3)
      ON CONFLICT (post_id) WHERE released_at IS NULL DO NOTHING
    `,
      [postId, currentUser.id, caseReference.trim()],
    )
    assert(rowCount === 1, 409, 'A legal hold is already active')
  })
}

export async function releasePostProofLegalHold(currentUser: PrivateUser, postId: string) {
  assert(isAdminUser(currentUser), 403, 'Forbidden')
  await runPostProofTransaction(async ({ query }) => {
    await lockPostForProof(query, postId)
    await query(
      `/* releasePostProofLegalHold */
      UPDATE post_proof_legal_holds SET released_at = CURRENT_TIMESTAMP, released_by_id = $2
      WHERE post_id = $1 AND released_at IS NULL
    `,
      [postId, currentUser.id],
    )
  })
}
