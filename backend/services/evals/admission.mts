import type { PlannedCase } from './run-types.mts'
import { listPersonalKeys, personalModels } from './provider-keys.mts'
import createHttpError from 'http-errors'
import { EVAL_SLOT_REQUIRED } from '@modules/on-error/error-codes'
import { reserveQuota } from './quota.mts'
import { readSlotTarget } from './community-slot-inventory.mts'
import { moderatorEvalsEnabled } from './moderator-evals-config.mts'
import { beginTransaction, write, type QueryExecutor } from '@data-stores/psql'
import type { ModelSelection } from '@modules/model-providers'
import { resolvePromptModel } from '@modules/model-providers/prompt-model'
import { awaitReportedEnqueueAdmission } from '@queues/background/enqueues'
import { enqueueEvalJob } from '@queues/background/enqueues/evals'
import { authorizeEvalSet } from './authorization.mts'
import { getEvalConfig } from './config.mts'
import { saveEvalJob } from './job-store.mts'
import assert from 'http-assert'

type Request = {
  evalSetId: string
  promptVersionIds: string[]
  byoKeyId?: string
} & (
  | { pilotCaseId: string; attempts?: never }
  | {
      pilotCaseId?: never
      attempts: number
    }
)

export type Prompt = ModelSelection & {
  community_prompt: boolean
  id: string
  prompt: string
  threshold: number
}

export async function loadPrompts(
  classifierId: string,
  ids: string[],
  query: QueryExecutor = write,
) {
  const { rows } = await query<
    Omit<Prompt, keyof ModelSelection> & { model_class: string; model_version: string | null }
  >(
    `/* evalRunnerPrompts */
     SELECT id, prompt, model_class, model_version,
       default_upper_threshold::float8 AS threshold,
       EXISTS(SELECT 1 FROM classifiers WHERE id = $1 AND candidate_kind = 'community_prompt') AS community_prompt
     FROM classifier_prompt_versions
     WHERE classifier_id = $1 AND id = ANY($2::uuid[]) AND deleted_at IS NULL
     ORDER BY id LIMIT $3`,
    [classifierId, ids, ids.length],
  )
  assert(rows.length === ids.length, 400, 'Unsupported eval prompt')
  return rows.map(({ model_class, model_version, ...prompt }) => {
    const selection = resolvePromptModel(model_class, model_version)
    return { ...prompt, ...selection }
  })
}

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
  if (byoKeyId !== undefined)
    assert(
      moderatorEvalsEnabled() && getEvalConfig().moderatorEnabled,
      404,
      'Personal eval keys unavailable',
    )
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
  if (pilot || limited || personal) {
    assert(promptVersionIds.length === 1 && planned === (pilot ? 1 : 3), 400, 'Invalid eval scope')
  }
  const prompts = await loadPrompts(set.classifier_id, promptVersionIds, query)
  const { rows } = await query<PlannedCase & { source_visibility: string; has_questions: boolean }>(
    `/* evalRunnerCases */
     SELECT c.id, c.source_visibility, c.priority, c.is_required AS required, jsonb_array_length(c.candidate_snapshot)>0 AS has_questions
     FROM eval_cases c JOIN eval_sets s ON s.id = c.eval_set_id
     WHERE c.eval_set_id = $1 AND (s.grader_kind = 'classifier' OR (s.grader_kind = 'topics' AND s.community_id IS NULL))
       AND ($2::uuid IS NULL OR c.id = $2)
     ORDER BY c.id LIMIT $3`,
    [evalSetId, pilotCaseId ?? null, maxCases + 1],
  )
  assert(rows.length && rows.length <= maxCases, 400, 'No eligible eval suite')
  if (personal)
    assert(
      rows.every(row => row.source_visibility === 'public' || row.source_visibility === 'custom'),
      403,
      'Personal keys require public content or custom text',
    )
  if (
    prompts.some(prompt =>
      personal ? prompt.prompt.includes('{{candidate}}') : prompt.provider === 'openai',
    )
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
  const jobId = await saveEvalJob(
    actor,
    evalSetId,
    {
      arms: prompts.map(({ id, provider, model }) => ({
        prompt_version_id: id,
        provider: personal?.provider ?? provider,
        model: personal ? personalModels[personal.provider] : model,
        is_production_equivalent:
          set.grader_kind === 'classifier' && !personal && provider === 'openai',
        provider_batch_ids: [],
      })),
      plannedCases: rows.map(({ id, priority, required }) => ({ id, priority, required })),
      planned,
      pilot,
      keyId: personal?.id ?? null,
      armIndex: 0,
      round: 1,
      attempts: [],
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
