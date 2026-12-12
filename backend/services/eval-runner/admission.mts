import { write } from '@data-stores/psql'
import type { ModelSelection } from '@modules/model-providers'
import { resolvePromptModel } from '@modules/model-providers/prompt-model'
import { awaitReportedEnqueueAdmission } from '@queues/background/enqueues'
import { enqueueEvalJob } from '@queues/background/enqueues/evals'
import { authorizeEvalSet } from '@services/evals/authorization'
import { getEvalConfig } from '@services/evals/config'
import { saveEvalJob } from '@services/evals/job-store'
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

export async function loadPrompts(classifierId: string, ids: string[]) {
  const { rows } = await write<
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
    assert(
      selection.provider === 'openai' || selection.provider === 'anthropic',
      400,
      'Unsupported eval prompt',
    )
    return { ...prompt, ...selection }
  })
}

export async function requestEvalRun(actor: string, request: Request, enqueue = enqueueEvalJob) {
  const { evalSetId, promptVersionIds, pilotCaseId, byoKeyId } = request
  const set = await authorizeEvalSet(actor, evalSetId)
  // #7871 supplies the worker's call-time key resolver. Never persist an unserviceable request.
  assert(byoKeyId === undefined, 400, 'Personal eval keys unavailable')
  const { maxCases, maxArms, maxAttempts } = getEvalConfig()
  const pilot = pilotCaseId !== undefined
  const planned = pilot ? 1 : request.attempts
  assert(
    Number.isSafeInteger(planned) && planned >= (pilot ? 1 : 3) && planned <= maxAttempts,
    400,
    'Invalid attempt count',
  )
  assert(promptVersionIds.length && promptVersionIds.length <= maxArms, 400, 'Invalid arm count')
  if (pilot || set.community_id !== null) {
    assert(promptVersionIds.length === 1 && planned === (pilot ? 1 : 3), 400, 'Invalid eval scope')
  }
  const prompts = await loadPrompts(set.classifier_id, promptVersionIds)
  const { rows } = await write<{ id: string; has_questions: boolean }>(
    `/* evalRunnerCases */
     SELECT c.id, jsonb_array_length(c.candidate_snapshot)>0 AS has_questions
     FROM eval_cases c JOIN eval_sets s ON s.id = c.eval_set_id
     WHERE c.eval_set_id = $1 AND s.grader_kind = 'classifier'
       AND ($2::uuid IS NULL OR c.id = $2)
     ORDER BY c.id LIMIT $3`,
    [evalSetId, pilotCaseId ?? null, maxCases + 1],
  )
  assert(rows.length && rows.length <= maxCases, 400, 'No eligible eval suite')
  if (prompts.some(prompt => prompt.provider === 'openai')) {
    assert(
      rows.every(row => row.has_questions),
      400,
      'Supply frozen candidate questions for every Decisions case',
    )
  }
  const jobId = await saveEvalJob(actor, evalSetId, {
    arms: prompts.map(({ id, provider, model }) => ({
      prompt_version_id: id,
      provider,
      model,
      is_production_equivalent: provider === 'openai',
      provider_batch_ids: [],
    })),
    caseIds: rows.map(row => row.id),
    planned,
    pilot,
    keyId: null,
    armIndex: 0,
    round: 1,
    attempts: [],
    phase: 'ready',
  })
  // The request is durable. Returning an error here could prompt a second paid run.
  await awaitReportedEnqueueAdmission(() => enqueue(jobId))
  return jobId
}
