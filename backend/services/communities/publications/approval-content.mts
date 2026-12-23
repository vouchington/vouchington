import { createCodedError } from '@vouchington/sentry'
import assert from 'http-assert'
import sql from 'sql-template-strings'
import { write, type TransactionQuery } from '@data-stores/psql'
import { COMMUNITY_POST_CONTENT_CHANGED } from '@modules/on-error/error-codes'

/**
 * The digest of the text the moderator saw, as sent with an approval: the `content_sha256` of the
 * approval queue entry. An approval applies only while the post still has this digest.
 */
export function parseApprovalContentSha256(contentSha256: string | undefined): Buffer {
  assert(
    contentSha256 !== undefined && /^[0-9a-f]{64}$/.test(contentSha256),
    422,
    'content_sha256 of the post version you reviewed is required to approve',
  )
  return Buffer.from(contentSha256, 'hex')
}

/** Why an approval's conditional update matched no row: the text changed, or the review did. */
export async function createApprovalConflictError(
  query: TransactionQuery,
  postId: string,
  contentSha256: Buffer,
): Promise<Error> {
  const { rows } = await write(
    sql`/* readApprovalContent */
      SELECT 1 FROM posts
      WHERE id = ${postId}
        AND deleted_at IS NULL
        AND llm_moderation_content_sha256 = ${contentSha256}`,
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
