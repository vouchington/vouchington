import type { PlannedCase } from './run-types.mts'
import { assertClassifierAdmissionInputs, loadPrompts } from './admission-classifiers.mts'
import { loadEffectiveBoundsForPrompts } from './bounds.mts'
import { listPersonalKeys, personalModels } from './provider-keys.mts'
import createHttpError from 'http-errors'
import { EVAL_SLOT_REQUIRED } from '@modules/on-error/error-codes'
import { reserveQuota } from './quota.mts'
import { readSlotTarget } from './community-slot-inventory.mts'
import { moderatorEvalsEnabled } from './moderator-evals-config.mts'
import { beginTransaction, type QueryExecutor } from '@data-stores/psql'
import { awaitReportedEnqueueAdmission } from '@queues/background/enqueues'
import { enqueueEvalJob } from '@queues/background/enqueues/evals'
import { authorizeEvalSet } from './authorization.mts'
import { getEvalConfig } from './config.mts'
import { saveEvalJob } from './job-store.mts'
import { resolveRunJudge } from './judge-prompt.mts'
import assert from 'http-assert'

type Request = {
  evalSetId: string
  promptVersionIds: string[]
  byoKeyId?: string
  judgePromptVersionId?: string
} & (
  | { pilotCaseId: string; attempts?: never }
  | {
      pilotCaseId?: never
      attempts: number
    }
)

export async function requestEvalRun(actor: string, request: Request, enqueue = enqueueEvalJob) {
  await using query = await beginTransaction()
  const jobId = await admitEvalRun(actor, request, { query })
  await query.commit()
  await awaitReportedEnqueueAdmission(() => enqueue(jobId))
  return jobId
}

async function admitEvalRun(actor: string, request: Request, { query }: { query: QueryExecutor }) {
  const { evalSetId, promptVersionIds, pilotCaseId, byoKeyId } = request
  const set = await authorizeEvalSet(actor, evalSetId, query)
  if (byoKeyId !== undefined) {
    assert(set.grader_kind !== 'story_post', 400, 'Story post evals do not support personal keys')
    assert(
      moderatorEvalsEnabled() && getEvalConfig().moderatorEnabled,
      404,
      'Personal eval keys unavailable',
    )
  }
  const personal =
    byoKeyId === undefined
      ? undefined
      : (await listPersonalKeys(actor, { query })).find(key => key.id === byoKeyId)
  assert(byoKeyId === undefined || personal, 400, 'Eval key unavailable')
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
  const limited = communityId !== null && !set.administrator && !personal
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
       jsonb_array_length(c.candidate_snapshot) > 0 AS has_questions,
       c.candidate_snapshot, c.expected_labels
     FROM eval_cases c JOIN eval_sets s ON s.id = c.eval_set_id
     WHERE c.eval_set_id = $1
       AND (s.grader_kind = 'classifier' OR (s.grader_kind IN ('topics', 'story_choice', 'story_post') AND s.community_id IS NULL))
       AND ($2::uuid IS NULL OR c.id = $2)
     ORDER BY c.id LIMIT $3`,
    [evalSetId, pilotCaseId ?? null, maxCases + 1],
  )
  assert(rows.length && rows.length <= maxCases, 400, 'No eligible eval suite')
  if (set.grader_kind === 'classifier') {
    assertClassifierAdmissionInputs(prompts, rows)
  }
  const judgeFields = await resolveRunJudge(
    query,
    set.grader_kind,
    byoKeyId,
    request.judgePromptVersionId,
    rows.every(row => row.has_questions),
  )
  if (personal)
    assert(
      rows.every(row => row.source_visibility === 'public' || row.source_visibility === 'custom'),
      403,
      'Personal keys require public content or custom text',
    )
  if (
    set.grader_kind === 'story_choice' ||
    (set.grader_kind === 'classifier' &&
      prompts.some(prompt =>
        personal ? prompt.prompt.includes('{{candidate}}') : prompt.provider === 'openai',
      ))
  ) {
    assert(
      rows.every(row => row.has_questions),
      400,
      'Supply frozen candidate questions for every Decisions case',
    )
  }
  if (limited) {
    if (!moderatorEvalsEnabled() || !(await readSlotTarget({ query, communityId })).active) {
      throw createHttpError(403, 'Active classifier slot required', { code: EVAL_SLOT_REQUIRED })
    }
    assert(pilot || prompts[0]!.provider !== 'openai', 400, 'Community runs require a batch model')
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
        provider: personal?.provider ?? provider,
        model: personal ? personalModels[personal.provider] : model,
        is_production_equivalent:
          (set.grader_kind === 'classifier' || set.grader_kind === 'story_choice') &&
          !personal &&
          provider === 'openai',
        provider_batch_ids: [],
        ...(boundsByPrompt ? { effective_bounds: boundsByPrompt.get(id) ?? null } : {}),
      })),
      plannedCases: rows.map(({ id, priority, required }) => ({ id, priority, required })),
      expectedLabels: Object.fromEntries(rows.map(row => [row.id, row.expected_labels])),
      planned,
      pilot,
      keyId: personal?.id ?? null,
      armIndex: 0,
      round: 1,
      attempts: [],
      ...judgeFields,
      phase: 'ready',
      completeSuite: (limited || set.grader_kind === 'topics') && !pilot,
    },
    query,
  )
  if (limited) await reserveQuota(query, communityId, pilotCaseId ?? null, jobId)
  return jobId
}

export async function admitCasePilot({
  query,
  currentUserId,
  input: { evalSetId },
  set: { classifier_id: classifierId },
  caseId,
}: {
  query: QueryExecutor
  currentUserId: string
  input: { evalSetId: string }
  set: { classifier_id: string }
  caseId: string
}) {
  const prompts = await query<{ id: string }>(
    `/* evalPilotPrompt */
      SELECT id FROM classifier_prompt_versions WHERE classifier_id=$1
      AND activated_at IS NOT NULL AND deactivated_at IS NULL AND deleted_at IS NULL LIMIT 1`,
    [classifierId],
  )
  assert(prompts.rows[0], 409, 'Activate a classifier prompt before adding a case')
  return admitEvalRun(
    currentUserId,
    { evalSetId, pilotCaseId: caseId, promptVersionIds: [prompts.rows[0].id] },
    { query },
  )
}
