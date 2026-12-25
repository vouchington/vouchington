import { freezeCommunityRevisions } from './community-revisions.mts'
import { caseRuleColumns, freezeCommunityRuleQuestions } from './community-rule-questions.mts'
import { freezeClassifierCandidates } from './case-candidates.mts'
import { insertEvalSet } from './sets.mts'
import { caseSource, type DirectSource } from './case-source.mts'
import { admitCasePilot } from './admission.mts'
import { awaitReportedEnqueueAdmission } from '@queues/background/enqueues'
import { enqueueEvalJob } from '@queues/background/enqueues/evals'
import { beginTransaction, type QueryExecutor } from '@data-stores/psql'
import assert from 'http-assert'
import sql from 'sql-template-strings'
import { authorizeEvalSet, type AuthorizedEvalSet, type EvalActor } from './authorization.mts'
import { getEvalConfig } from './config.mts'
import type { StoryPostCapture, StoryPostCaptureResult } from './story-post-case.mts'
import type { TopicCapture } from './topic-case.mts'
import type { StoryChoiceCapture, FrozenCandidateSnapshot } from './freeze-candidates.mts'
import { freezeEvalCase, type EvalCaseInput } from './freeze-case.mts'

export async function addEvalCase(
  actor: EvalActor,
  input: EvalCaseInput,
  enqueue = enqueueEvalJob,
  capture?: TopicCapture,
  captureStoryPost?: StoryPostCapture,
  captureStoryChoice?: StoryChoiceCapture,
) {
  const set = await authorizeEvalSet(actor, input.evalSetId)
  assert(
    !set.community_id || input.source.kind !== 'rss',
    400,
    'Community cases require a post or custom text',
  )
  assert(!set.archived_at, 404, 'Eval set unavailable')
  const { candidates, expectedLabels, source, storyCapture } = await freezeEvalCase(
    set.grader_kind,
    input,
    capture,
    captureStoryPost,
    captureStoryChoice,
    set.classifier_primitive,
  )
  await using query = await beginTransaction()
  const { caseId, jobId } = await insertCase(
    actor.id,
    { ...input, expectedLabels },
    {
      query,
      set,
      source,
      candidates: set.community_id
        ? await freezeCommunityRuleQuestions(set.community_id, candidates, { query })
        : candidates,
      storyCapture,
      isRevisionCase: false,
    },
  )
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
  actor: EvalActor,
  communityId: string,
  classifierId: string,
  input: RevisionCaseInput,
  enqueue = enqueueEvalJob,
) {
  await using query = await beginTransaction()
  const set =
    input.set_id === undefined
      ? await insertEvalSet(
          actor,
          { communityId, classifierId, graderKind: 'classifier' },
          { query },
        )
      : await authorizeEvalSet(actor, input.set_id, { query })
  assert(
    set.community_id === communityId && set.classifier_id === classifierId && !set.archived_at,
    404,
    'Eval set unavailable',
  )
  const candidates = await freezeCommunityRevisions(communityId, input.revision_ids, { query })
  const { jobId } = await insertCase(
    actor.id,
    {
      evalSetId: set.id,
      source: input.source,
      expectedLabels: input.matches ? candidates.map(c => c.key) : [],
      priority: 'medium',
      required: true,
    },
    {
      query,
      set,
      source: input.source,
      isRevisionCase: true,
      // Freezing drops `ruleQuestion`, since it also takes caller-supplied candidates, so the
      // question read with each revision is attached afterwards, in the same order.
      candidates: freezeClassifierCandidates(candidates, set.classifier_primitive).map(
        (candidate, index) => {
          const { ruleQuestion } = candidates[index]!
          return ruleQuestion ? { ...candidate, ruleQuestion } : candidate
        },
      ),
    },
  )
  assert(jobId, 500, 'Missing community pilot')
  await query.commit()
  await awaitReportedEnqueueAdmission(() => enqueue(jobId))
  return { id: set.id, pilot_id: jobId }
}

async function insertCase(
  currentUserId: string,
  input: EvalCaseInput & { expectedLabels: readonly string[] },
  {
    query,
    set,
    source,
    candidates,
    storyCapture,
    isRevisionCase,
  }: {
    query: QueryExecutor
    set: AuthorizedEvalSet
    source: Parameters<typeof caseSource>[0]
    storyCapture?: StoryPostCaptureResult | undefined
    isRevisionCase: boolean
    candidates: FrozenCandidateSnapshot
  },
) {
  const { maxCases } = getEvalConfig()
  const { ruleIds, ruleQuestions } = caseRuleColumns(set.community_id, candidates)
  // Best-effort admission. Concurrent additions can each see room under the same limit.
  // lock-reason: prevents: restoring curator identity after deletion; writer: deleteOwnAccount and deleteUserAsStaff.
  const statement = sql`/* addEvalCase */
    WITH source(title, body, visibility, post_id, item_id, community_id, context) AS (`
  statement.append(caseSource(source))
  statement.append(sql`), added AS (
    INSERT INTO eval_cases (eval_set_id, input_snapshot, source_visibility, source_post_id,
      source_rss_feed_item_id, source_story_id, expected_labels, priority, is_required, added_by_id, is_revision_case, has_candidates, candidate_snapshot)
    SELECT ${input.evalSetId}, `)
  if (storyCapture && input.source.kind === 'post') {
    statement.append(
      sql`jsonb_build_object('title', ${storyCapture.title}::text, 'body', ${storyCapture.publishedAt}::text)`,
    )
  } else {
    statement.append(sql`jsonb_build_object('title', title, 'body', body) || context`)
  }
  statement.append(sql`,
      visibility, post_id, item_id, ${storyCapture?.storyId ?? null}::uuid, ${input.expectedLabels}, ${input.priority}, ${input.required},
      ${currentUserId}, ${isRevisionCase}, ${candidates.length > 0}, ${JSON.stringify(candidates)}::jsonb
    FROM source CROSS JOIN fn_lock_active_user_for_mutation(${currentUserId})
    WHERE (${set.community_id}::uuid IS NULL OR visibility = 'custom'
      OR community_id = ${set.community_id})
      AND (SELECT count(*) FROM (SELECT 1 FROM eval_cases
        WHERE eval_set_id = ${input.evalSetId} AND archived_at IS NULL LIMIT ${maxCases}) existing) < ${maxCases}
    RETURNING id
  ), ruled AS (
    INSERT INTO eval_case_community_rules (eval_case_id, community_agent_prompt_id, rule_question)
    SELECT DISTINCT added.id, rule.id, frozen.rule_question
    FROM added
      CROSS JOIN unnest(${ruleIds}::uuid[], ${ruleQuestions}::community_rule_questions[])
        AS frozen(rule_id, rule_question)
      JOIN community_agent_prompts rule
        ON rule.id = frozen.rule_id AND rule.community_id = ${set.community_id}
  )
  SELECT id FROM added`)
  const { rows } = await query<{ id: string }>(statement)
  assert(rows[0], 409, 'Source unavailable for this set or case limit reached')
  const caseId = rows[0].id
  const jobId = set.community_id
    ? await admitCasePilot({ query, currentUserId, input, set, caseId })
    : undefined
  return { caseId, jobId }
}
