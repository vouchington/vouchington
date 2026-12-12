import { write, type TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'

/** Inserts a vote event directly into post_votes, with arbitrary ip values. */
export async function insertTestPostVote(
  postId: string,
  userId: string,
  ipAddress: string,
  score: number,
  id?: string,
  query?: TransactionQuery,
): Promise<void> {
  await write(
    sql`/* insertTestPostVote */
    INSERT INTO post_votes (id, post_id, user_id, score, ip_address)
    VALUES (COALESCE(${id}::uuid, uuidv7()), ${postId}, ${userId}, ${score}, ${ipAddress}::inet)
  `,
    { query },
  )
}
