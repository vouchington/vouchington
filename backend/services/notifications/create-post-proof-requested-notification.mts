import type { TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { getPostPagePath } from '@ts-shared/utils/post-paths'

export async function createPostProofRequestedNotification(
  query: TransactionQuery,
  authorUserId: string,
  postId: string,
  postType: string,
  reportId: string,
): Promise<void> {
  // The notification insert also captures the durable push intent.
  await query(sql`/* createPostProofRequestedNotification */
    INSERT INTO notifications (user_id, entity_type, moderation_report_id, kind, delivery_type, target_path, event_key)
    VALUES (
      ${authorUserId}, 'moderation_report', ${reportId}, 'post_proof_requested', 'subscription',
      ${getPostPagePath(postType, postId)}, ${`post-proof-request:${reportId}`}
    )
  `)
}
