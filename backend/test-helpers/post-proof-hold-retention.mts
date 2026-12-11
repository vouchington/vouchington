import { write } from '@data-stores/psql'

export async function insertTestReleasedPostProofHold(
  postId: string,
  actorId: string,
  releasedAt: Date,
) {
  const { rows } = await write<{ id: string }>(
    `/* insertTestReleasedPostProofHold */ INSERT INTO post_proof_legal_holds
      (post_id, placed_by_id, case_reference, released_at, released_by_id)
      VALUES ($1, $2, 'Matter 2026-01', $3, $2) RETURNING id`,
    [postId, actorId, releasedAt],
  )
  return rows[0]!.id
}

export async function getTestPostProofHold(id: string) {
  const { rows } = await write<{
    post_id: string
    case_reference: string
    placed_by_id: string
    released_by_id: string | null
    released_at: Date | null
  }>(
    '/* getTestPostProofHold */ SELECT post_id, case_reference, placed_by_id, released_by_id, released_at FROM post_proof_legal_holds WHERE id = $1',
    [id],
  )
  return rows[0] ?? null
}

export async function listTestPostProofHoldIds(postId: string) {
  const { rows } = await write<{ id: string }>(
    '/* listTestPostProofHoldIds */ SELECT id FROM post_proof_legal_holds WHERE post_id = $1 ORDER BY id',
    [postId],
  )
  return rows.map(row => row.id)
}

export async function hardDeleteTestPostWithProofHold(postId: string) {
  await write('/* hardDeleteTestPostWithProofHold */ DELETE FROM posts WHERE id = $1', [postId])
}
