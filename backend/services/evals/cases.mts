import { beginTransaction, write } from '@data-stores/psql'
import {
  freezeClassifierCandidates,
  type ClassifierCandidateInput,
  type FrozenClassifierCandidate,
} from './case-candidates.mts'
import { awaitReportedEnqueueAdmission } from '@queues/background/enqueues'
import { enqueueEvalJob } from '@queues/background/enqueues/evals'
import assert from 'http-assert'
import sql from 'sql-template-strings'
import { admitCasePilot } from './admission.mts'
import { authorizeEvalScope, authorizeEvalSet } from './authorization.mts'
import { caseSource, loadRssInput, type DirectSource } from './case-source.mts'
import { getEvalConfig } from './config.mts'
import {
  freezeStoryChoice,
  type StoryChoiceCandidate,
  type StoryChoiceCapture,
} from './freeze-candidates.mts'
export { updateEvalCaseExpectedLabels } from './case-labels.mts'
import { evalPage, evalPageSize } from './pagination.mts'
import { validatePrecisionFloor } from './precision-floor.mts'
import type { PlannedCase } from './run-types.mts'
import {
  freezeStoryPost,
  type StoryPostCapture,
  type StoryPostCaptureResult,
} from './story-post-case.mts'
import { freezeTopics, type TopicCapture } from './topic-case.mts'

export type { StoryChoiceCandidate }

export type { ScoreCriterion } from './case-candidates.mts'

type SetInput = {
  classifierId: string
  communityId: string | null
  precisionFloor?: number
  graderKind: 'classifier' | 'topics' | 'story_choice' | 'story_post'
}
type Snapshot = { title: string; body: string }
type CaseInput = {
  evalSetId: string
  source: DirectSource | { kind: 'rss'; id: string } | { kind: 'story'; id: string }
  expectedLabels?: readonly string[]
  acceptableLabels?: readonly string[]
  forbiddenLabels?: readonly string[]
  priority: PlannedCase['priority']
  required: boolean
  candidates?: (ClassifierCandidateInput | StoryChoiceCandidate)[]
}
export type EvalCase = PlannedCase & {
  input_snapshot: Snapshot & {
    rss_media_type?: string
    moderation_texts?: string[]
    rss_feed_title?: string
    published_at?: string
  }
  grader_kind?: string
  candidate_snapshot: (FrozenClassifierCandidate & Partial<StoryChoiceCandidate>)[]
  expected_labels: string[]
  source_visibility: 'public' | 'restricted' | 'private' | 'custom'
}

export async function createEvalSet(currentUserId: string, input: SetInput) {
  await authorizeEvalScope(currentUserId, input.communityId)
  const { precisionFloor = 0.8 } = input
  validatePrecisionFloor(precisionFloor)
  assert(
    (input.graderKind !== 'topics' && input.graderKind !== 'story_choice') ||
      input.communityId === null,
    400,
    input.graderKind === 'story_choice'
      ? 'Story choice requires a global set'
      : 'Topics require a global set',
  )
  assert(
    input.graderKind !== 'story_post' || input.communityId === null,
    400,
    'Story post evals require a global set',
  )
  // lock-reason: prevents: restoring creator identity after deletion; writer: deleteUser.
  const { rows } = await write<{ id: string }>(sql`/* createEvalSet */
    INSERT INTO eval_sets (classifier_id, community_id, grader_kind, created_by_id, precision_floor)
    SELECT id, ${input.communityId}, ${input.graderKind}, ${currentUserId}, ${precisionFloor}
    FROM classifiers CROSS JOIN fn_lock_active_user_for_mutation(${currentUserId})
    WHERE id = ${input.classifierId} AND deleted_at IS NULL
    RETURNING id`)
  assert(rows[0], 404, 'Classifier unavailable')
  return rows[0].id
}

export async function addEvalCase(
  currentUserId: string,
  input: CaseInput,
  enqueue = enqueueEvalJob,
  capture?: TopicCapture,
  captureStoryPost?: StoryPostCapture,
  captureStoryChoice?: StoryChoiceCapture,
) {
  const set = await authorizeEvalSet(currentUserId, input.evalSetId)
  const { maxCases } = getEvalConfig()
  assert(
    set.grader_kind === 'story_post' || input.source.kind !== 'story',
    400,
    'Story sources require a story_post eval set',
  )
  let candidates: EvalCase['candidate_snapshot']
  let expectedLabels: readonly string[]
  let storyCapture: StoryPostCaptureResult | undefined
  let feedTitle: string | undefined
  let publishedAt: string | undefined
  if (set.grader_kind === 'topics') {
    assert(input.expectedLabels !== undefined, 400, 'Expected labels required')
    expectedLabels = input.expectedLabels
    candidates = await freezeTopics(
      { ...input, expectedLabels, candidates: input.candidates as { key: string; title: string; body: string }[] },
      capture,
    )
  } else if (set.grader_kind === 'story_post') {
    assert(input.expectedLabels !== undefined, 400, 'Expected labels required')
    expectedLabels = input.expectedLabels
    const frozen = await freezeStoryPost(
      { ...input, expectedLabels, candidates: input.candidates as { key: string; title: string; body: string }[] },
      captureStoryPost,
    )
    candidates = frozen.candidates
    storyCapture = frozen.captured
  } else if (set.grader_kind === 'story_choice') {
    const frozen = await freezeStoryChoice(
      {
        ...input,
        source: input.source as DirectSource | { kind: 'rss'; id: string },
      },
      captureStoryChoice,
    )
    candidates = frozen.candidates
    expectedLabels = frozen.expectedLabels
    feedTitle = frozen.feedTitle
    publishedAt = frozen.publishedAt
  } else {
    assert(input.expectedLabels !== undefined, 400, 'Expected labels required')
    expectedLabels = input.expectedLabels
    candidates = freezeClassifierCandidates(
      (input.candidates ?? []) as ClassifierCandidateInput[],
    )
  }
  const source =
    input.source.kind === 'rss'
      ? await loadRssInput(input.source.id, {
          storyChoice: set.grader_kind === 'story_choice',
          feedTitle,
          publishedAt,
        })
      : input.source.kind === 'story'
        ? {
            kind: 'custom' as const,
            title: storyCapture!.title,
            body: storyCapture!.publishedAt,
          }
        : input.source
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
      visibility, post_id, item_id, ${expectedLabels}, ${input.priority}, ${input.required},
      ${currentUserId}, ${JSON.stringify(candidates)}::jsonb
    FROM source CROSS JOIN fn_lock_active_user_for_mutation(${currentUserId})
    WHERE (${set.community_id}::uuid IS NULL OR visibility IN ('public', 'custom')
      OR community_id = ${set.community_id})
      AND (SELECT count(*) FROM (SELECT 1 FROM eval_cases
        WHERE eval_set_id = ${input.evalSetId} LIMIT ${maxCases}) existing) < ${maxCases}
    RETURNING id`)
  await using query = await beginTransaction()
  const { rows } = await query<{ id: string }>(statement)
  assert(rows[0], 409, 'Source unavailable for this set or case limit reached')
  const caseId = rows[0].id
  const jobId =
    set.community_id && !set.administrator
      ? await admitCasePilot({ query, currentUserId, input, set, caseId })
      : undefined
  await query.commit()
  if (jobId) await awaitReportedEnqueueAdmission(() => enqueue(jobId))
  return caseId
}

// This projection is also the export boundary. Check live deletion on the primary in case
// admission overlapped the delete transaction and missed its UPDATE of existing cases.
export async function listEvalCases(
  currentUserId: string,
  evalSetId: string,
  options: { before?: string; limit?: number } = {},
) {
  await authorizeEvalSet(currentUserId, evalSetId)
  const limit = evalPageSize(options.limit)
  const { rows } = await write<EvalCase & { source_deleted_at: Date | null }>(
    `/* listEvalCases */
     SELECT e.id, e.priority, e.is_required AS required, e.expected_labels, e.source_visibility,
       COALESCE(e.source_deleted_at, p.deleted_at, item.deleted_at) AS source_deleted_at,
       CASE WHEN COALESCE(e.source_deleted_at, p.deleted_at, item.deleted_at) IS NULL
         THEN e.input_snapshot
         ELSE jsonb_build_object('title', '[source deleted]', 'body', '[source deleted]')
       END AS input_snapshot,
       CASE WHEN COALESCE(e.source_deleted_at, p.deleted_at, item.deleted_at) IS NULL
         THEN e.candidate_snapshot ELSE '[]'::jsonb END AS candidate_snapshot
     FROM eval_cases e
     LEFT JOIN posts p ON p.id = e.source_post_id
     LEFT JOIN rss_feed_items item ON item.id = e.source_rss_feed_item_id
     WHERE e.eval_set_id = $1 AND e.id < $2
     ORDER BY e.id DESC LIMIT $3`,
    [evalSetId, options.before ?? 'ffffffff-ffff-ffff-ffff-ffffffffffff', limit + 1],
  )
  return evalPage(rows, limit)
}

/** Trusted runner only. Never use this projection for a display or export. */
export async function getEvalCaseForRun(
  evalSetId: string,
  caseId: string,
  keySource: 'platform' | 'byo',
) {
  const config = getEvalConfig()
  const { rows } = await write<EvalCase>(
    `/* getEvalCaseForRun */
     SELECT e.id, s.grader_kind, e.input_snapshot, e.candidate_snapshot, e.expected_labels,
       e.priority, e.is_required AS required, e.source_visibility
     FROM eval_cases e JOIN eval_sets s ON s.id = e.eval_set_id
     WHERE e.eval_set_id = $1 AND e.id = $2
       AND ($3 = 'platform' OR e.source_visibility IN ('public', 'custom'))
       AND CASE WHEN s.community_id IS NULL THEN $4::boolean ELSE $5::boolean END`,
    [evalSetId, caseId, keySource, config.adminEnabled, config.moderatorEnabled],
  )
  assert(rows[0], 403, 'Case unavailable for this run')
  return rows[0]
}
