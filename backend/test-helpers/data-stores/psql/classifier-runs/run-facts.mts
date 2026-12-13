import { read, write, type QueryExecutor } from '@data-stores/psql'
import sql from 'sql-template-strings'
import {
  insertClassifierRunCandidates,
  insertClassifierRunStoryCandidates,
} from '../../../../services/classifier-runs/run-candidates.mts'
import { insertClassifierRunCommunityPrompts } from '../../../../services/classifier-runs/run-community-prompts.mts'

export type ClassifierRunFacts = {
  id: string
  classifier_slug: string
  post_id: string | null
  rss_feed_item_id: string | null
  input_sha256: Buffer
  configuration_sha256: Buffer
  prompt_version_id: string | null
  resolved_provider: string | null
  resolved_model: string | null
  decision_batch_id: string | null
  provider_attempts_started: number
  sweep_enqueue_count: number
  terminal_failure_kind: string | null
  terminal_failed_at: Date | null
  superseded_at: Date | null
  lease_token: string | null
  outcomes_persisted_at: Date | null
  completed_at: Date | null
}

export type ClassifierRunRequestFacts = {
  id: string
  classifier_slug: string
  input_sha256: Buffer
  run_identity_id: string | null
  run_settled_at: Date | null
  no_work_at: Date | null
  stale_at: Date | null
}

export type ClassifierRunFactsSubject =
  | { postId: string; rssFeedItemId: null }
  | { postId: null; rssFeedItemId: string }

/** Every run receipt of one subject (a post or a feed item), optionally scoped to one classifier. */
export async function getSubjectClassifierRunFacts(
  subject: ClassifierRunFactsSubject,
  slug: string | null = null,
  query: QueryExecutor = read,
): Promise<ClassifierRunFacts[]> {
  const { rows } = await query<ClassifierRunFacts>(sql`/* getSubjectClassifierRunFacts */
    SELECT run.id, classifier.slug AS classifier_slug, run.post_id, run.rss_feed_item_id,
      run.input_sha256, run.configuration_sha256, run.decision_batch_id,
      run.prompt_version_id, run.resolved_provider, run.resolved_model,
      run.provider_attempts_started, run.sweep_enqueue_count, run.terminal_failure_kind,
      run.terminal_failed_at, run.superseded_at, run.lease_token, run.outcomes_persisted_at,
      run.completed_at
    FROM classifier_runs run
    JOIN classifiers classifier ON classifier.id = run.classifier_id
    WHERE run.post_id IS NOT DISTINCT FROM ${subject.postId}::uuid
      AND run.rss_feed_item_id IS NOT DISTINCT FROM ${subject.rssFeedItemId}::uuid
      AND (${slug}::text IS NULL OR classifier.slug = ${slug})
    ORDER BY run.id
  `)
  return rows
}

/** Every run receipt of one post, optionally scoped to one classifier, oldest first. */
export function getClassifierRunFacts(
  postId: string,
  slug: string | null = null,
  query: QueryExecutor = read,
): Promise<ClassifierRunFacts[]> {
  return getSubjectClassifierRunFacts({ postId, rssFeedItemId: null }, slug, query)
}

/** Every request row of one subject (a post or a feed item), optionally scoped to one classifier. */
export async function getSubjectClassifierRunRequestFacts(
  subject: ClassifierRunFactsSubject,
  slug: string | null = null,
): Promise<ClassifierRunRequestFacts[]> {
  const { rows } =
    await write<ClassifierRunRequestFacts>(sql`/* getSubjectClassifierRunRequestFacts */
    SELECT request.id, classifier.slug AS classifier_slug, request.input_sha256, request.run_identity_id,
      request.run_settled_at, request.no_work_at, request.stale_at
    FROM classifier_run_requests request
    JOIN classifiers classifier ON classifier.id = request.classifier_id
    WHERE request.post_id IS NOT DISTINCT FROM ${subject.postId}::uuid
      AND request.rss_feed_item_id IS NOT DISTINCT FROM ${subject.rssFeedItemId}::uuid
      AND (${slug}::text IS NULL OR classifier.slug = ${slug})
    ORDER BY request.id
  `)
  return rows
}

export function getClassifierRunRequestFacts(
  postId: string,
  slug: string | null = null,
): Promise<ClassifierRunRequestFacts[]> {
  return getSubjectClassifierRunRequestFacts({ postId, rssFeedItemId: null }, slug)
}

/** The candidate topics a run captured at reservation, in captured order. */
export async function getClassifierRunCandidateTopicIdsForTest(runId: string): Promise<string[]> {
  const { rows } = await write<{
    topic_id: string
  }>(sql`/* getClassifierRunCandidateTopicIdsForTest */
    SELECT topic_id FROM classifier_run_candidates WHERE run_id = ${runId} ORDER BY ordinal
  `)
  return rows.map(row => row.topic_id)
}

/** Exercises production candidate capture with the shared test database query resource. */
export function captureClassifierRunCandidatesForTest(runId: string, topicIds: readonly string[]) {
  return insertClassifierRunCandidates(write, runId, topicIds, null)
}

/** Exercises production story-candidate capture with the shared test database query resource. */
export function captureClassifierRunStoryCandidatesForTest(
  runId: string,
  candidates: Parameters<typeof insertClassifierRunStoryCandidates>[2],
) {
  return insertClassifierRunStoryCandidates(write, runId, candidates)
}

/** Exercises production community-prompt persistence with the shared test database query resource. */
export function insertClassifierRunCommunityPromptsForTest(
  runId: string,
  promptIds: readonly string[],
) {
  return insertClassifierRunCommunityPrompts(write, runId, promptIds)
}

/** Community prompt ids stored for one owned run, in configuration order. */
export async function getClassifierRunCommunityPromptIdsForTest(runId: string): Promise<string[]> {
  const { rows } = await write<{
    community_agent_prompt_id: string
  }>(sql`/* getClassifierRunCommunityPromptIdsForTest */
    SELECT community_agent_prompt_id FROM classifier_run_community_prompts
    WHERE run_id = ${runId} ORDER BY ordinal
  `)
  return rows.map(row => row.community_agent_prompt_id)
}

/** Prompt ids inside one owned run's replay envelope, in the envelope's array order. */
export async function getClassifierRunConfigurationCommunityPromptIdsForTest(
  runId: string,
): Promise<string[]> {
  const { rows } = await write<{ id: string }>(sql`
    /* getClassifierRunConfigurationCommunityPromptIdsForTest */
    SELECT item.prompt ->> 'id' AS id
    FROM classifier_runs run
    CROSS JOIN LATERAL jsonb_array_elements(run.configuration_json -> 'prompts')
      WITH ORDINALITY AS item (prompt, ordinal)
    WHERE run.id = ${runId}
    ORDER BY item.ordinal
  `)
  return rows.map(row => row.id)
}

export async function expireClassifierRunLeaseForTest(runId: string): Promise<void> {
  await write(sql`/* expireClassifierRunLeaseForTest */
    UPDATE classifier_runs
    SET leased_at = clock_timestamp() - INTERVAL '2 minutes',
      lease_expires_at = clock_timestamp() - INTERVAL '1 second'
    WHERE id = ${runId}
  `)
}

export async function setClassifierRunSweepEnqueueCountForTest(
  runId: string,
  count: number,
): Promise<void> {
  await write(sql`/* setClassifierRunSweepEnqueueCountForTest */
    UPDATE classifier_runs SET sweep_enqueue_count = ${count} WHERE id = ${runId}
  `)
}

/** Removes a run's request row, as a request lost before it settled would be. */
export async function deleteClassifierRunRequestsForTest(postId: string): Promise<void> {
  await write(sql`/* deleteClassifierRunRequestsForTest */
    DELETE FROM classifier_run_requests WHERE post_id = ${postId}
  `)
}

export async function markClassifierRunTerminalForTest(runId: string, kind: string): Promise<void> {
  await write(sql`/* markClassifierRunTerminalForTest */
    UPDATE classifier_runs
    SET terminal_failure_kind = ${kind}, terminal_failed_at = clock_timestamp(),
      lease_token = NULL, leased_at = NULL, lease_expires_at = NULL
    WHERE id = ${runId}
  `)
}
