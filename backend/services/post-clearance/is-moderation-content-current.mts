import { write } from '@data-stores/psql'

/**
 * Whether the post still carries this content digest. A listener job for a replaced digest is
 * stale: the newer edit has its own job. Content edits reset clearance in the producer's own
 * transaction, so a listener or a reconciliation replay never resets it again.
 */
export async function isPostModerationContentCurrent(
  postId: string,
  contentSha256: Buffer,
): Promise<boolean> {
  const { rowCount } = await write(
    `/* isPostModerationContentCurrent */
      SELECT 1 FROM posts WHERE id = $1 AND llm_moderation_content_sha256 = $2`,
    [postId, contentSha256],
  )
  return (rowCount ?? 0) > 0
}
