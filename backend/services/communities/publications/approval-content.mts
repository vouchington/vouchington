import { createCodedError } from '@vouchington/sentry'
import assert from 'http-assert'
import sql from 'sql-template-strings'
import { write, type TransactionQuery } from '@data-stores/psql'
import { COMMUNITY_POST_CONTENT_CHANGED, CONFLICT } from '@modules/on-error/error-codes'
import { moderatorReviewVersionSql } from './get.mts'

const REVIEW_VERSION = /^[0-9a-f]{64}(?::[0-9a-f-]{36})?(?::held)?$/

type ReviewDecision = 'approve' | 'reject'
const DECIDING = { approve: 'approving', reject: 'rejecting' } as const

export function parseReviewVersion(
  reviewVersion: string | undefined,
  decision: ReviewDecision,
): string {
  assert(
    reviewVersion !== undefined && REVIEW_VERSION.test(reviewVersion),
    422,
    `review_version of the post you reviewed is required to ${decision}`,
  )
  return reviewVersion
}

/** Why a decision's conditional update matched no row: what was shown changed, or the review did. */
export async function createReviewConflictError(
  query: TransactionQuery,
  postId: string,
  reviewVersion: string,
  decision: ReviewDecision,
): Promise<Error> {
  const { rows } = await write(
    sql`/* readReviewedContent */
      SELECT 1 FROM posts post
      LEFT JOIN community_post_reviews cpr ON cpr.post_id = post.id
      WHERE post.id = ${postId}
        AND post.deleted_at IS NULL
        AND `
      .append(moderatorReviewVersionSql('post', 'cpr'))
      .append(sql` = ${reviewVersion}`),
    { query },
  )
  return rows.length === 0
    ? createCodedError(
        409,
        `The post changed since you loaded it. Review it again before ${DECIDING[decision]}.`,
        COMMUNITY_POST_CONTENT_CHANGED,
      )
    : createCodedError(409, 'Community post review changed concurrently', CONFLICT)
}
