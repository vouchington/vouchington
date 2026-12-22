import type { TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'

/** Saves and retitles a post inside the caller's transaction, so only that executor sees either. */
export async function saveAndRetitlePostInTransaction(
  query: TransactionQuery,
  userId: string,
  postId: string,
  title: string,
): Promise<void> {
  await query(sql`/* saveUncommittedPost */
    INSERT INTO relation__user__save__post (subject_id, object_id) VALUES (${userId}, ${postId})`)
  await query(
    sql`/* retitleUncommittedPost */ UPDATE posts SET title = ${title} WHERE id = ${postId}`,
  )
}
