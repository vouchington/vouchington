import { freezeCommunityRevisions } from './community-revisions.mts'
import {
  freezeClassifierCandidates,
  type CaseInput,
  type FrozenClassifierCandidate,
} from './case-candidates.mts'
import { insertEvalSet } from './sets.mts'
export { createEvalSet } from './sets.mts'
import { caseSource, loadRssInput, type DirectSource } from './case-source.mts'
import { admitCasePilot } from './admission.mts'
import { awaitReportedEnqueueAdmission } from '@queues/background/enqueues'
import { enqueueEvalJob } from '@queues/background/enqueues/evals'
import { beginTransaction, type QueryExecutor } from '@data-stores/psql'
import assert from 'http-assert'
import sql from 'sql-template-strings'
import { authorizeEvalSet, type AuthorizedEvalSet } from './authorization.mts'
import { getEvalConfig } from './config.mts'
export { listEvalCases, getEvalCaseForRun, type EvalCase } from './case-reads.mts'
import {
  freezeStoryPost,
  type StoryPostCapture,
  type StoryPostCaptureResult,
} from './story-post-case.mts'
import { freezeTopics, type TopicCapture } from './topic-case.mts'

export type { ScoreCriterion } from './case-candidates.mts'

export async function addEvalCase(
  currentUserId: string,
  input: CaseInput,
  enqueue = enqueueEvalJob,
  capture?: TopicCapture,
  captureStoryPost?: StoryPostCapture,
) {
  const set = await authorizeEvalSet(currentUserId, input.evalSetId)
  assert(
    !set.community_id || input.source.kind !== 'rss',
    400,
    'Community cases require a post or custom text',
  )
  assert(
    set.grader_kind === 'story_post' || input.source.kind !== 'story',
    400,
    'Story sources require a story_post eval set',
  )
  let candidates: FrozenClassifierCandidate[]
  let storyCapture: StoryPostCaptureResult | undefined
  if (set.grader_kind === 'topics') {
    candidates = await freezeTopics(input, capture)
  } else if (set.grader_kind === 'story_post') {
    const frozen = await freezeStoryPost(input, captureStoryPost)
    candidates = frozen.candidates
    storyCapture = frozen.captured
  } else {
    candidates = freezeClassifierCandidates(input.candidates ?? [])
  }
  const source =
    input.source.kind === 'rss'
      ? await loadRssInput(input.source.id)
      : input.source.kind === 'story'
        ? {
            kind: 'custom' as const,
            title: storyCapture!.title,
            body: storyCapture!.publishedAt,
          }
        : input.source
  await using query = await beginTransaction()
  const { caseId, jobId } = await insertCase(currentUserId, input, {
    query,
    set,
    source,
    candidates,
    storyCapture,
  })
  await query.commit()
  if (jobId) await awaitReportedEnqueueAdmission(() => enqueue(jobId))
  return caseId
}

export type RevisionCaseInput = {
  set_id?: string
  revision_ids: string[]
  source: DirectSource
  matches: boolean
}

export async function addCommunityRevisionCase(
  currentUserId: string,
  communityId: string,
  classifierId: string,
  input: RevisionCaseInput,
  enqueue = enqueueEvalJob,
) {
  await using query = await beginTransaction()
  const set =
    input.set_id === undefined
      ? await insertEvalSet(
          currentUserId,
          { communityId, classifierId, graderKind: 'classifier' },
          { query },
        )
      : await authorizeEvalSet(currentUserId, input.set_id, { query })
  assert(
    set.community_id === communityId && set.classifier_id === classifierId,
    404,
    'Eval set unavailable',
  )
  const candidates = await freezeCommunityRevisions(communityId, input.revision_ids, { query })
  const { jobId } = await insertCase(
    currentUserId,
    {
      evalSetId: set.id,
      source: input.source,
      expectedLabels: input.matches ? candidates.map(c => c.key) : [],
      priority: 'medium',
      required: true,
    },
    { query, set, source: input.source, candidates: freezeClassifierCandidates(candidates) },
  )
  assert(jobId, 500, 'Missing community pilot')
  await query.commit()
  await awaitReportedEnqueueAdmission(() => enqueue(jobId))
  return { id: set.id, pilot_id: jobId }
}

async function insertCase(
  currentUserId: string,
  input: CaseInput,
  {
    query,
    set,
    source,
    candidates,
    storyCapture,
  }: {
    query: QueryExecutor
    set: AuthorizedEvalSet
    source: Parameters<typeof caseSource>[0]
    storyCapture?: StoryPostCaptureResult | undefined
    candidates: FrozenClassifierCandidate[]
  },
) {
  const { maxCases } = getEvalConfig()
  // Best-effort admission. Concurrent additions can each see room under the same limit.
  // lock-reason: prevents: restoring curator identity after deletion; writer: deleteUser.
  const statement = sql`/* addEvalCase */
    WITH source(title, body, visibility, post_id, item_id, community_id, context) AS (`
  statement.append(caseSource(source))
  statement.append(sql`)
    INSERT INTO eval_cases (eval_set_id, input_snapshot, source_visibility, source_post_id,
      source_rss_feed_item_id, expected_labels, priority, is_required, added_by_id, candidate_snapshot)
    SELECT ${input.evalSetId}, `)
  if (storyCapture && input.source.kind === 'post') {
    statement.append(
      sql`jsonb_build_object('title', ${storyCapture.title}::text, 'body', ${storyCapture.publishedAt}::text)`,
    )
  } else {
    statement.append(sql`jsonb_build_object('title', title, 'body', body) || context`)
  }
  statement.append(sql`,
      visibility, post_id, item_id, ${input.expectedLabels}, ${input.priority}, ${input.required},
      ${currentUserId}, ${JSON.stringify(candidates)}::jsonb
    FROM source CROSS JOIN fn_lock_active_user_for_mutation(${currentUserId})
    WHERE (${set.community_id}::uuid IS NULL OR visibility = 'custom'
      OR community_id = ${set.community_id})
      AND (SELECT count(*) FROM (SELECT 1 FROM eval_cases
        WHERE eval_set_id = ${input.evalSetId} LIMIT ${maxCases}) existing) < ${maxCases}
    RETURNING id`)
  const { rows } = await query<{ id: string }>(statement)
  assert(rows[0], 409, 'Source unavailable for this set or case limit reached')
  const caseId = rows[0].id
  const jobId = set.community_id
    ? await admitCasePilot({ query, currentUserId, input, set, caseId })
    : undefined
  return { caseId, jobId }
}
