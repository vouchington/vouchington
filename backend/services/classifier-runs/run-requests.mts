import type { QueryExecutor } from '@data-stores/psql'
import sql, { type SQLStatement } from 'sql-template-strings'
import type { ClassifierRunSubject } from './types.mts'
import { getClassifierRunsWorkLimit } from './work-limits.mts'

function requestSubject(subject: ClassifierRunSubject): SQLStatement {
  return subject.postId !== null
    ? sql`request.post_id = ${subject.postId}`
    : sql`request.rss_feed_item_id = ${subject.rssFeedItemId}`
}

/**
 * Records that a subject became eligible, in the caller's transaction and independent of any
 * classifier configuration, so the sweep can recover it even if no receipt is ever reserved.
 * Re-approval re-arms the same content version; an unsettled request for older content is stale.
 */
export async function requestClassifierRuns(
  query: QueryExecutor,
  input: {
    subject: ClassifierRunSubject
    inputSha256: Buffer
    classifierSlugs: readonly string[]
    /** Automatic recovery preserves same-content progress, reopening only a stale request. */
    rearmOnSameContent?: boolean
    /** The post review version this request is armed for; see `input_review_version`. */
    inputReviewVersion?: string
    /** A brand-new post has no earlier requests to mark stale. */
    skipStaleInvalidation?: boolean
  },
): Promise<void> {
  if (input.classifierSlugs.length === 0) return
  const slugs = [...input.classifierSlugs]
  if (!input.skipStaleInvalidation) {
    await query(
      sql`/* markStaleClassifierRunRequests */
    -- no-mistakes-disable-next-line postgres-bounded-statements -- The post or item index scopes invalidation to one subject and the requested classifiers. Every unsettled older digest must become stale before current work is armed.
    UPDATE classifier_run_requests request
    SET stale_at = clock_timestamp()
    FROM classifiers classifier
    WHERE classifier.id = request.classifier_id AND classifier.slug = ANY(${slugs}::text[])
      AND (${input.subject.postId}::uuid IS NULL OR EXISTS (
        SELECT 1 FROM posts post
        WHERE post.id = ${input.subject.postId} AND post.deleted_at IS NULL
          AND post.llm_moderation_content_sha256 = ${input.inputSha256}
      ))
      AND request.input_sha256 <> ${input.inputSha256}
      AND request.run_settled_at IS NULL AND request.no_work_at IS NULL AND request.stale_at IS NULL
      AND `.append(requestSubject(input.subject)),
    )
  }
  const conflict =
    input.subject.postId !== null
      ? sql`(classifier_id, post_id, input_sha256) WHERE post_id IS NOT NULL`
      : sql`(classifier_id, rss_feed_item_id, input_sha256) WHERE rss_feed_item_id IS NOT NULL`
  await query(
    sql`/* upsertClassifierRunRequests */
    INSERT INTO classifier_run_requests
      (classifier_id, post_id, rss_feed_item_id, input_sha256, input_review_version)
    SELECT classifier.id, ${input.subject.postId}::uuid, ${input.subject.rssFeedItemId}::uuid,
      ${input.inputSha256}, ${input.inputReviewVersion ?? null}
    FROM classifiers classifier
    WHERE classifier.slug = ANY(${slugs}::text[])
      AND (${input.subject.postId}::uuid IS NULL OR EXISTS (
        SELECT 1 FROM posts post
        WHERE post.id = ${input.subject.postId} AND post.deleted_at IS NULL
          AND post.llm_moderation_content_sha256 = ${input.inputSha256}
      ))
    ORDER BY classifier.id
    ON CONFLICT `
      .append(conflict)
      .append(
        input.rearmOnSameContent === false
          ? ' DO UPDATE SET stale_at = NULL WHERE classifier_run_requests.stale_at IS NOT NULL'
          : ' DO UPDATE SET run_identity_id = NULL, run_settled_at = NULL, no_work_at = NULL, stale_at = NULL, cursor_community_prompt_activated_at = NULL, cursor_community_prompt_id = NULL, sweep_upper_bound_community_prompt_activated_at = NULL, sweep_upper_bound_community_prompt_id = NULL, community_prompt_traversal = classifier_run_requests.community_prompt_traversal + 1, has_new_community_prompt_decision = false, community_prompt_completed_at = NULL, input_review_version = EXCLUDED.input_review_version',
      ),
  )
}

/**
 * Records requests for a batch of just-upserted feed items at their current content digest, in the
 * upsert transaction. Unlike a re-approval, a re-upsert of the same content never re-arms a request
 * that settled with a run or as no work; an unsettled request for older content is stale. A request
 * the sweep retired as stale (the item was deleted, or its content moved on) is re-armed, because
 * the item is live at that content again.
 */
export async function requestRssFeedItemClassifierRuns(
  query: QueryExecutor,
  rssFeedItemIds: readonly string[],
  classifierSlugs: readonly string[],
): Promise<void> {
  if (rssFeedItemIds.length === 0 || classifierSlugs.length === 0) return
  const ids = [...rssFeedItemIds]
  const slugs = [...classifierSlugs]
  await query(sql`/* markStaleRssFeedItemClassifierRunRequests */
    -- no-mistakes-disable-next-line postgres-bounded-statements -- The feed-item index scopes invalidation to the upserted IDs. Each can have multiple obsolete digests per classifier, and all must become stale before current work is armed.
    UPDATE classifier_run_requests request
    SET stale_at = clock_timestamp()
    FROM classifiers classifier, rss_feed_items item
    WHERE classifier.id = request.classifier_id AND classifier.slug = ANY(${slugs}::text[])
      AND item.id = request.rss_feed_item_id AND item.id = ANY(${ids}::uuid[])
      AND request.input_sha256 <> item.gemini_embedding_2_content_sha256
      AND request.run_settled_at IS NULL AND request.no_work_at IS NULL AND request.stale_at IS NULL
  `)
  await query(sql`/* insertRssFeedItemClassifierRunRequests */
    INSERT INTO classifier_run_requests (classifier_id, rss_feed_item_id, input_sha256)
    SELECT classifier.id, item.id, item.gemini_embedding_2_content_sha256
    FROM rss_feed_items item
    CROSS JOIN classifiers classifier
    WHERE item.id = ANY(${ids}::uuid[]) AND classifier.slug = ANY(${slugs}::text[])
    ORDER BY classifier.id, item.id, item.gemini_embedding_2_content_sha256
    ON CONFLICT (classifier_id, rss_feed_item_id, input_sha256)
      WHERE rss_feed_item_id IS NOT NULL
      DO UPDATE SET stale_at = NULL WHERE classifier_run_requests.stale_at IS NOT NULL
  `)
}

type ClassifierRunRequestSettlement =
  | { kind: 'run'; runId: string; inputSha256: Buffer }
  | { kind: 'no-work'; inputSha256: Buffer; preserveReservedRun?: boolean }
  /** Settles every unsettled request of the subject, or only the one for `inputSha256` when given. */
  | { kind: 'stale'; inputSha256?: Buffer }

/** Settles the subject's request in the transaction that decided its outcome. */
export async function settleClassifierRunRequest(
  query: QueryExecutor,
  slug: string,
  subject: ClassifierRunSubject,
  settlement: ClassifierRunRequestSettlement,
): Promise<void> {
  const runId = settlement.kind === 'run' ? settlement.runId : null
  const unsettled = sql` AND request.run_settled_at IS NULL AND request.no_work_at IS NULL
      AND request.stale_at IS NULL`
  const scope =
    settlement.kind !== 'stale'
      ? sql` AND request.input_sha256 = ${settlement.inputSha256}`
      : settlement.inputSha256
        ? unsettled.append(sql` AND request.input_sha256 = ${settlement.inputSha256}`)
        : unsettled
  // A duplicate dispatch after admission closes must not detach an in-flight paid verdict.
  if (settlement.kind === 'no-work' && settlement.preserveReservedRun)
    scope.append(sql` AND request.run_identity_id IS NULL`)
  await query(
    sql`/* settleClassifierRunRequest */
    UPDATE classifier_run_requests request
    SET run_identity_id = ${runId},
      run_settled_at = CASE WHEN ${settlement.kind === 'run'} THEN clock_timestamp() END,
      no_work_at = CASE WHEN ${settlement.kind === 'no-work'} THEN clock_timestamp() END,
      stale_at = CASE WHEN ${settlement.kind === 'stale'} THEN clock_timestamp() END
    FROM classifiers classifier
    WHERE classifier.id = request.classifier_id AND classifier.slug = ${slug}
      AND `
      .append(requestSubject(subject))
      .append(scope),
  )
}

/** A superseded run with no replacement returns its request to the sweep. */
export async function reopenClassifierRunRequests(
  query: QueryExecutor,
  runId: string,
): Promise<void> {
  const batchSize = getClassifierRunsWorkLimit('discovery_page_size')
  while (true) {
    // oxlint-disable no-await-in-loop -- bounded batch UPDATE drains requests settled by this run
    // no-mistakes-disable-next-line query-reached-per-item: batched UPDATE reopening requests for one run in DynamicConfig discovery_page_size pages (hard max 1000)
    const { rowCount } = await query(
      sql`/* reopenClassifierRunRequests */
      WITH target AS (
        SELECT id
        FROM classifier_run_requests
        WHERE run_identity_id = ${runId}
        ORDER BY id
        LIMIT ${batchSize}
      )
      UPDATE classifier_run_requests request
      SET run_identity_id = NULL, run_settled_at = NULL
      FROM target
      WHERE request.id = target.id
    `,
    )
    // oxlint-enable no-await-in-loop
    if ((rowCount ?? 0) < batchSize) break
  }
}
