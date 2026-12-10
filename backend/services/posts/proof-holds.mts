import { beginTransaction } from '@data-stores/psql'
import type { PrivateUser } from '@services/users/types'
import { isAdminUser } from '@services/users/authorization'
import assert from 'http-assert'
import { lockPostForProof } from './proof-access.mts'

export async function placePostProofLegalHold(currentUser: PrivateUser, postId: string) {
  assert(isAdminUser(currentUser), 403, 'Forbidden')
  await using query = await beginTransaction()
  await lockPostForProof(query, postId)
  await query(
    `/* placePostProofLegalHold */
    INSERT INTO post_proof_legal_holds (post_id, placed_by_id)
    VALUES ($1, $2)
    ON CONFLICT (post_id) WHERE released_at IS NULL DO NOTHING
  `,
    [postId, currentUser.id],
  )
  await query.commit()
}

export async function releasePostProofLegalHold(currentUser: PrivateUser, postId: string) {
  assert(isAdminUser(currentUser), 403, 'Forbidden')
  await using query = await beginTransaction()
  await lockPostForProof(query, postId)
  await query(
    `/* releasePostProofLegalHold */
    UPDATE post_proof_legal_holds SET released_at = CURRENT_TIMESTAMP, released_by_id = $2
    WHERE post_id = $1 AND released_at IS NULL
  `,
    [postId, currentUser.id],
  )
  await query.commit()
}
