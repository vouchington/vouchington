import type { PlannedCase } from './run-types.mts'
import { assertAdmissionCaseInputs, loadPrompts } from './admission-classifiers.mts'
import { loadEffectiveBoundsForPrompts } from './bounds.mts'
import { listPersonalKeys, evalSelection, isProductionDecision } from './provider-keys.mts'
import createHttpError from 'http-errors'
import { EVAL_SLOT_REQUIRED } from '@modules/on-error/error-codes'
import { reserveQuota } from './quota.mts'
import { readSlotTarget } from './community-slot-inventory.mts'
import { moderatorEvalsEnabled } from './moderator-evals-config.mts'
import { beginTransaction, type QueryExecutor } from '@data-stores/psql'
import { awaitReportedEnqueueAdmission } from '@queues/background/enqueues'
import { enqueueEvalJob } from '@queues/background/enqueues/evals'
import { authorizeEvalSet, type AuthorizedEvalSet, type EvalActor } from './authorization.mts'
import { getEvalConfig } from './config.mts'
import { saveEvalJob } from './job-store.mts'
import { resolveRunJudge } from './judge-prompt.mts'
import assert from 'http-assert'

type Request = {
  evalSetId: string
  promptVersionIds: string[]
  byoKeyId?: string
  judgePromptVersionId?: string
  measureComparison?: boolean
} & (
  | { pilotCaseId: string; attempts?: never }
  | {
      pilotCaseId?: never
      attempts: number
    }
)

export async function requestEvalRun(actor: EvalActor, request: Request, enqueue = enqueueEvalJob) {
  await using query = await beginTransaction()
  const set = await authorizeEvalSet(actor, request.evalSetId, { query })
  const jobId = await admitEvalRun(actor.id, request, { query, set })
  await query.commit()
  await awaitReportedEnqueueAdmission(() => enqueue(jobId))
  return jobId
}

async function admitEvalRun(
  actor: string,
  request: Request,
  { query, set }: { query: QueryExecutor; set: AuthorizedEvalSet },
) {
  const { evalSetId, promptVersionIds, pilotCaseId, byoKeyId } = request
  if (byoKeyId !== undefined) {
    assert(set.grader_kind !== 'story_post', 400, 'Story post evals do not support personal keys')
    assert(moderatorEvalsEnabled(), 404, 'Personal eval keys unavailable')
  }
  const personal =
    byoKeyId === undefined
      ? undefined
      : (await listPersonalKeys(actor, { query })).find(key => key.id === byoKeyId)
  assert(byoKeyId === undefined || personal, 400, 'Eval key unavailable')
  if (set.grader_kind === 'classifier')
    assert(
      personal?.provider !== 'anthropic',
      400,
      'Anthropic keys cannot run classifier evals. Choose OpenAI, Gemini or OpenRouter.',
    )
  else assert(personal?.provider !== 'openrouter', 400, 'OpenRouter keys require a classifier eval')
  const { maxCases, maxArms, maxAttempts } = getEvalConfig()
  const pilot = pilotCaseId !== undefined
  const planned = pilot ? 1 : request.attempts
  assert(
    Number.isSafeInteger(planned) && planned >= (pilot ? 1 : 3) && planned <= maxAttempts,
    400,
    'Invalid attempt count',
  )
  assert(promptVersionIds.length && promptVersionIds.length <= maxArms, 400, 'Invalid arm count')
  const { community_id: communityId } = set
  const limited = communityId !== null && !personal
  if (pilot || limited || personal)
    assert(promptVersionIds.length === 1 && planned === (pilot ? 1 : 3), 400, 'Invalid eval scope')
  const prompts = await loadPrompts(set.classifier_id, promptVersionIds, query)
  const { rows } = await query<
    PlannedCase & {
      source_visibility: string
      has_questions: boolean
      candidate_snapshot: {
        key: string
        candidateId?: string
        criteria?: { value: number; description: string }[]
      }[]
      expected_labels: string[]
    }
  >(
    `/* evalRunnerCases */
     SELECT c.id, c.source_visibility, c.priority, c.is_required AS required,
       c.has_candidates AS has_questions, c.candidate_snapshot, c.expected_labels
     FROM eval_cases c JOIN eval_sets s ON s.id = c.eval_set_id
     LEFT JOIN posts p ON p.id = c.source_post_id
     LEFT JOIN rss_feed_items item ON item.id = c.source_rss_feed_item_id
     LEFT JOIN stories story ON story.id=c.source_story_id
     WHERE c.eval_set_id = $1 AND c.archived_at IS NULL AND s.archived_at IS NULL
       AND (COALESCE(c.source_deleted_at, LEAST(p.deleted_at, item.deleted_at, story.deleted_at), 'infinity'::timestamptz)
            > CURRENT_TIMESTAMP - INTERVAL '90 days')
       AND (s.grader_kind = 'classifier' OR (s.grader_kind IN ('topics', 'story_choice', 'story_post') AND s.community_id IS NULL))
       AND ($2::uuid IS NULL OR c.id = $2)
     ORDER BY c.id LIMIT $3`,
    [evalSetId, pilotCaseId ?? null, maxCases + 1],
  )
  assert(rows.length && rows.length <= maxCases, 400, 'No eligible eval suite')
  assertAdmissionCaseInputs(set.grader_kind, prompts, rows, Boolean(personal))
  const judgeFields = await resolveRunJudge(
    query,
    set.grader_kind,
    byoKeyId,
    request.judgePromptVersionId,
    rows.every(row => row.has_questions),
  )
  if (limited) {
    if (!(await readSlotTarget({ query, communityId })).active) {
      throw createHttpError(403, 'Active classifier slot required', { code: EVAL_SLOT_REQUIRED })
    }
  }
  const boundsByPrompt =
    set.grader_kind === 'classifier'
      ? await loadEffectiveBoundsForPrompts({
          query,
          classifierId: set.classifier_id,
          communityId: set.community_id,
          prompts,
          cases: rows,
        })
      : undefined
  const jobId = await saveEvalJob(
    actor,
    evalSetId,
    {
      arms: prompts.map(({ id, provider, model }) => ({
        prompt_version_id: id,
        ...evalSelection(set.grader_kind, provider, model, personal?.provider),
        is_production_equivalent:
          !personal && isProductionDecision(set.grader_kind, provider, model),
        provider_batch_ids: [],
        ...(boundsByPrompt ? { effective_bounds: boundsByPrompt.get(id) ?? null } : {}),
      })),
      plannedCases: rows.map(({ id, priority, required, expected_labels }) => ({
        id,
        priority,
        required,
        expected_labels,
      })),
      planned,
      pilot,
      keyId: personal?.id ?? null,
      administratorAdmitted: set.administrator,
      armIndex: 0,
      round: 1,
      attempts: [],
      ...judgeFields,
      phase: 'ready',
      completeSuite:
        !pilot &&
        (limited ||
          set.grader_kind === 'topics' ||
          (request.measureComparison === true && prompts.length > 1)),
    },
    query,
  )
  if (limited) await reserveQuota(query, communityId, pilotCaseId ?? null, jobId)
  return jobId
}

export async function admitCasePilot({
  query,
  currentUserId,
  input: { evalSetId, pilotPromptVersionId },
  set,
  caseId,
}: {
  query: QueryExecutor
  currentUserId: string
  input: { evalSetId: string; pilotPromptVersionId?: string }
  set: AuthorizedEvalSet
  caseId: string
}) {
  const prompts = await query<{ id: string }>(
    `/* evalPilotPrompt */
      SELECT id FROM classifier_prompt_versions WHERE classifier_id=$1
      AND deleted_at IS NULL AND CASE WHEN $2::uuid IS NULL
      THEN activated_at IS NOT NULL AND deactivated_at IS NULL ELSE id=$2 END LIMIT 1`,
    [set.classifier_id, pilotPromptVersionId ?? null],
  )
  assert(
    prompts.rows[0],
    409,
    pilotPromptVersionId
      ? 'Selected pilot prompt unavailable'
      : 'Activate a classifier prompt before adding a case',
  )
  return admitEvalRun(
    currentUserId,
    { evalSetId, pilotCaseId: caseId, promptVersionIds: [prompts.rows[0].id] },
    { query, set },
  )
}
