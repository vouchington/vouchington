import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'

export async function setPostClassifierPostHashForTest(
  postId: string,
  hash: Buffer,
): Promise<void> {
  await write(sql`/* setPostClassifierPostHashForTest */
    UPDATE posts SET llm_moderation_content_sha256 = ${hash} WHERE id = ${postId}
  `)
}

/** The moderation content hash that fences the classifier runs of one post. */
export async function getPostClassifierPostHashForTest(postId: string): Promise<Buffer> {
  const { rows } = await write<{ hash: Buffer }>(sql`/* getPostClassifierPostHashForTest */
    SELECT llm_moderation_content_sha256 AS hash FROM posts WHERE id = ${postId}
  `)
  if (!rows[0]) throw new Error(`Post not found: ${postId}`)
  return rows[0].hash
}
