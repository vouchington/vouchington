import {
  beginTransaction,
  registerPostCommitAction,
  type TransactionQuery,
} from '@data-stores/psql'
import { enqueueClassifierRunDispatcher } from '@queues/ai-agents/enqueues/classifier-run'
import { requestClassifierRuns, type CurrentClassifierRunInput } from '@services/classifier-runs'
import { COMMUNITY_MODERATION_CLASSIFIER_SLUG } from '@voucha/types/entities/community-moderation-classifier'
import sql, { type SQLStatement } from 'sql-template-strings'
import { applyStoredCommunityVerdict } from './moderation-run-stored-verdict.mts'
import { reviewVersionSql } from './get.mts'

/**
 * SQL over `post`: the post has text the classifier can read, the same fields as
 * `createPostModerationContent().texts`. A post without any has nothing to classify, so it never
 * requests a run instead of holding a request no provider call could ever settle.
 */
const POST_HAS_MODERATION_TEXT = `(
      post.title <> ''
      OR post.markdown <> ''
      OR EXISTS (
        SELECT 1 FROM experiences report
        WHERE report.post_id = post.id AND report.outcome_text <> ''
      )
      OR EXISTS (
        SELECT 1 FROM bank_account_experiences bank
        WHERE bank.post_id = post.id AND bank.bonus_requirements <> ''
      )
      OR EXISTS (
        SELECT 1 FROM post_images image WHERE image.post_id = post.id AND image.caption <> ''
      )
    )`

/**
 * SQL over `review` and `post`: this is not held text that a moderator then approved. That
 * decision stands, so the text is neither classified nor paid for again. Being held is not a
 * decision: held text that is published without one is checked like any other.
 */
const NOT_HELD_TEXT_A_MODERATOR_APPROVED = `(
      review.automod_action IS DISTINCT FROM 'hold'
      OR review.automod_flagged_content_sha256 IS DISTINCT FROM post.llm_moderation_content_sha256
      OR review.reviewed_content_sha256 IS DISTINCT FROM post.llm_moderation_content_sha256
    )`

/**
 * SQL over `review` and `post`: the post is published in its community, or is waiting for an
 * approval the classifier may still settle. A waiting post is left alone once platform clearance
 * rejected it, a platform override covers it, or a person approved or reinstated this text.
 */
const CLASSIFIABLE_REVIEW = `(
      (review.approved_at IS NOT NULL AND ${NOT_HELD_TEXT_A_MODERATOR_APPROVED})
      OR (
        review.approved_at IS NULL
        AND review.platform_override_at IS NULL
        AND post.rejected_at IS NULL
        AND review.reviewed_content_sha256 IS DISTINCT FROM post.llm_moderation_content_sha256
      )
    )`

/**
 * Selects a post that is published or waiting for approval in its community and reads the
 * moderation-content digest the community moderation run keys its receipt on, and the review
 * version. Null otherwise, so an unpublished, rejected, deleted, textless or community-less post,
 * or held text a moderator then approved, is never classified or acted on.
 */
export async function readCommunityModerationInput(
  query: TransactionQuery,
  subject: { postId: string | null },
): Promise<CurrentClassifierRunInput | null> {
  if (subject.postId === null) throw new Error('community moderation subject must be a post')
  const { rows } = await query<{
    input_sha256: Buffer
    community_id: string
    review_version: string
  }>(
    sql`/* readCommunityModerationInput */
    SELECT post.llm_moderation_content_sha256 AS input_sha256, review.community_id,
      `
      .append(reviewVersionSql('post'))
      .append(sql` AS review_version
    FROM posts post
    JOIN community_post_reviews review ON review.post_id = post.id
    WHERE post.id = ${subject.postId}
      AND post.deleted_at IS NULL
      AND review.rejected_at IS NULL
      AND review.unpublished_at IS NULL
      AND `)
      .append(CLASSIFIABLE_REVIEW)
      .append(' AND ')
      .append(POST_HAS_MODERATION_TEXT),
  )
  const row = rows[0]
  return row
    ? {
        inputSha256: row.input_sha256,
        communityId: row.community_id,
        reviewVersion: row.review_version,
      }
    : null
}

/** SQL over `request` selecting requests whose post can still be classified at its content. */
export function communityModerationRequestEligibility(): SQLStatement {
  return sql`EXISTS (
      SELECT 1
      FROM posts post
      JOIN community_post_reviews review ON review.post_id = post.id
      WHERE post.id = request.post_id
        AND post.deleted_at IS NULL
        AND review.rejected_at IS NULL
        AND review.unpublished_at IS NULL
        AND post.llm_moderation_content_sha256 = request.input_sha256
        AND `
    .append(CLASSIFIABLE_REVIEW)
    .append(' AND ')
    .append(POST_HAS_MODERATION_TEXT).append(sql`
    )`)
}

/**
 * Requests the community moderation run for a post in the caller's transaction, so the request
 * commits or rolls back with the publication change that made the post eligible. The shared
 * dispatcher is enqueued only after that transaction commits; the durable request is what the
 * sweep recovers from if the enqueue is lost. Returns false, writing nothing, when the post is not
 * currently eligible. An 'edit' first applies a stored verdict on the edited text. It requests
 * nothing when one applies. It rearms the request when a rule changed since the text was
 * classified, so the current wording is asked, and otherwise requests the run as usual.
 */
export async function requestCommunityModerationRun(
  query: TransactionQuery,
  postId: string,
  intent: 'approval' | 'automatic-recovery' | 'edit' = 'approval',
): Promise<boolean> {
  const subject = { postId, rssFeedItemId: null }
  const current = await readCommunityModerationInput(query, subject)
  if (!current) return false
  const stored =
    intent === 'edit' ? await applyStoredCommunityVerdict(query, postId, current) : null
  if (stored === 'applied') return false
  await requestClassifierRuns(query, {
    subject,
    inputSha256: current.inputSha256,
    classifierSlugs: [COMMUNITY_MODERATION_CLASSIFIER_SLUG],
    rearmOnSameContent: intent === 'approval' || stored === 'rules-changed',
    inputReviewVersion: current.reviewVersion,
  })
  registerPostCommitAction(query, async () => {
    await enqueueClassifierRunDispatcher({
      classifier: COMMUNITY_MODERATION_CLASSIFIER_SLUG,
      postId,
      rssFeedItemId: null,
    })
  })
  return true
}

/**
 * Requests the run for a post in a transaction of its own, for the callers that have no lifecycle
 * transaction to join: the post-content-changed listener ('edit') and post-created recovery. The
 * request is idempotent per content digest, so a replay of either never queues a second run.
 */
export async function requestCommunityModerationRunForPost(
  postId: string,
  intent: 'automatic-recovery' | 'edit' = 'automatic-recovery',
): Promise<boolean> {
  await using query = await beginTransaction()
  const requested = await requestCommunityModerationRun(query, postId, intent)
  await query.commit()
  return requested
}
