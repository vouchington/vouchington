import { write } from '@data-stores/psql'

export async function hasTestPostProof(postId: string): Promise<boolean> {
  const { rowCount } = await write(
    '/* hasTestPostProof */ SELECT id FROM post_proofs WHERE post_id = $1',
    [postId],
  )
  return rowCount === 1
}

export async function elapseTestPostProofDeadline(reportId: string): Promise<void> {
  await write(
    '/* elapseTestPostProofDeadline */ UPDATE moderation_reports SET proof_deadline_at = CURRENT_TIMESTAMP WHERE id = $1',
    [reportId],
  )
}
