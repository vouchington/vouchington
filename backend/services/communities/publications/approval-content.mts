import { createCodedError } from '@vouchington/sentry'
import assert from 'http-assert'
import sql from 'sql-template-strings'
import { write, type TransactionQuery } from '@data-stores/psql'
import { COMMUNITY_POST_CONTENT_CHANGED } from '@modules/on-error/error-codes'

/**
 * The version of a post a moderator reviews, as SQL over a `posts` row with the given alias: its
 * moderation content digest and, for a link post, the link. Reads return it as `review_version`
 * and an approval applies only while it is unchanged. Opaque to clients.
 */
export function reviewVersionSql(alias: 'post' | 'live_post' | 'rp'): string {
  return `encode(sha256(${alias}.llm_moderation_content_sha256 ||
    COALESCE(uuid_send(${alias}.url_id), ''::bytea)), 'hex')`
}

export function parseReviewVersion(reviewVersion: string | undefined): string {
  assert(
    reviewVersion !== undefined && /^[0-9a-f]{64}$/.test(reviewVersion),
    422,
    'review_version of the post you reviewed is required to approve',
  )
  return reviewVersion
}

/** Why an approval's conditional update matched no row: the post changed, or the review did. */
export async function createApprovalConflictError(
  query: TransactionQuery,
  postId: string,
  reviewVersion: string,
): Promise<Error> {
  const { rows } = await write(
    sql`/* readApprovalContent */
      SELECT 1 FROM posts post
      WHERE post.id = ${postId}
        AND post.deleted_at IS NULL
        AND `
      .append(reviewVersionSql('post'))
      .append(sql` = ${reviewVersion}`),
    { query },
  )
  return rows.length === 0
    ? createCodedError(
        409,
        'The post changed since you loaded it. Review it again before approving.',
        COMMUNITY_POST_CONTENT_CHANGED,
      )
    : createCodedError(409, 'Community post review changed concurrently', 'CONFLICT')
}
