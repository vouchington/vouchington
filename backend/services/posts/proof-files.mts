import { write, type TransactionQuery } from '@data-stores/psql'
import { decryptSecret, encryptSecret } from '@modules/token-secrets'
import { recordPostPublicationChange } from '@services/post-publication'
import type { PrivateUser } from '@services/users/types'
import { isAdminUser } from '@services/users/authorization'
import assert from 'http-assert'
import sql from 'sql-template-strings'
import { lockPostForProof } from './proof-access.mts'
import { runPostProofTransaction } from './proof-transaction.mts'

const MAX_PROOF_BYTES = 1024 * 1024
const MAX_PROOF_BASE64_LENGTH = Math.ceil(MAX_PROOF_BYTES / 3) * 4

function validatePostProofUpload(value: unknown): string {
  assert(
    typeof value === 'string' && value.length <= MAX_PROOF_BASE64_LENGTH,
    422,
    'Invalid proof file',
  )
  const file = Buffer.from(value, 'base64')
  assert(
    file.length <= MAX_PROOF_BYTES && file.toString('base64') === value,
    422,
    'Invalid proof file',
  )
  assert(getProofExtension(file), 422, 'Proof must be a PNG, JPEG or PDF')
  return value
}

function getProofExtension(file: Buffer): string | null {
  if (file.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'png'
  if (file.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))) return 'jpg'
  if (file.subarray(0, 5).equals(Buffer.from('%PDF-'))) return 'pdf'
  return null
}

export async function uploadPostProof(currentUser: PrivateUser, postId: string, raw: unknown) {
  const content = validatePostProofUpload(raw)
  await runPostProofTransaction(({ query }) =>
    uploadPostProofInTransaction(query, currentUser, postId, content),
  )
}

export async function uploadPostProofInTransaction(
  query: TransactionQuery,
  currentUser: PrivateUser,
  postId: string,
  content: string,
) {
  const post = await lockPostForProof(query, postId)
  assert(post.created_by_id === currentUser.id, 404, 'Post not found')
  const ciphertext = encryptSecret(content, `post-proof:${postId}`)
  const { rowCount } = await query(
    `/* uploadPostProof */
      INSERT INTO post_proofs (post_id, content_ciphertext)
      SELECT $1::uuid, $2
      WHERE NOT EXISTS (
        SELECT 1 FROM moderation_reports
        WHERE post_id = $1 AND reviewed_at IS NULL
          AND proof_deadline_at < statement_timestamp() AND proof_received_at IS NULL
      )
      ON CONFLICT (post_id) DO NOTHING
    `,
    [postId, ciphertext],
  )
  assert(rowCount === 1, 409, 'Proof is already attached or the deadline has passed')
  // A serializable edit waiting on our existing post lock must retry if its
  // snapshot predates this first attachment. Advance the row version without changing its timestamp.
  await query(
    `/* uploadPostProof.advancePostRowVersion */
      -- no-mistakes-disable-next-line postgres-no-generated-column-writes: the self-assignment advances only the locked row version and preserves the trigger-managed timestamp
      UPDATE posts SET updated_at = updated_at WHERE id = $1`,
    [postId],
  )
  await query(
    `/* receivePostProof */
      UPDATE moderation_reports
      SET proof_received_at = LEAST(proof_deadline_at, statement_timestamp())
      WHERE post_id = $1 AND reviewed_at IS NULL AND proof_deadline_at IS NOT NULL
        AND proof_received_at IS NULL
    `,
    [postId],
  )
}

export async function downloadPostProof(currentUser: PrivateUser, postId: string) {
  assert(isAdminUser(currentUser), 403, 'Forbidden')
  const { rows } = await write<{
    review_token: string
    content_ciphertext: string
  }>(sql`/* downloadPostProof */
    SELECT proof.review_token, proof.content_ciphertext
    FROM post_proofs proof JOIN posts post ON post.id = proof.post_id
    WHERE proof.post_id = ${postId} AND post.deleted_at IS NULL
  `)
  const row = rows[0]
  assert(row, 404, 'Proof not found')
  const file = Buffer.from(decryptSecret(row.content_ciphertext, `post-proof:${postId}`), 'base64')
  return { file, proofId: row.review_token, extension: getProofExtension(file) }
}

export async function removePostProof(currentUser: PrivateUser, postId: string) {
  await runPostProofTransaction(async ({ query }) => {
    const post = await lockPostForProof(query, postId)
    assert(post.created_by_id === currentUser.id, 404, 'Post not found')
    assert(!post.legal_hold, 409, 'Post is under legal hold')
    const { rows } = await query<{ verified_at: Date | null }>(
      '/* removePostProof */ DELETE FROM post_proofs WHERE post_id = $1 RETURNING verified_at',
      [postId],
    )
    if (rows[0]?.verified_at) {
      await recordPostPublicationChange(query, {
        scope: { type: 'post', postId },
        reason: 'post_updated',
      })
    }
  })
}
