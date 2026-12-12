import { write } from '@data-stores/psql'
import { isPricedModel, type ModelSelection } from '@modules/model-providers'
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
      measurement: { kind: 'rate' } | { kind: 'verdict'; promptVersionId: string }
    }
)

type Prompt = ModelSelection & { id: string; prompt: string; threshold: number }

export async function loadPrompts(classifierId: string, ids: string[]) {
  const { rows } = await write<Prompt>(
    `/* evalRunnerPrompts */
     SELECT id, prompt, model_provider AS provider, model_name AS model,
       default_upper_threshold::float8 AS threshold
     FROM classifier_prompt_versions
     WHERE classifier_id = $1 AND id = ANY($2::uuid[]) AND deleted_at IS NULL
       AND model_provider IN ('openai', 'anthropic')
     ORDER BY id LIMIT $3`,
    [classifierId, ids, ids.length],
  )
  assert(
    rows.length === ids.length && rows.every(row => isPricedModel(row.provider, row.model)),
    400,
    'Unsupported eval prompt',
  )
  return rows
}

export async function requestEvalRun(actor: string, request: Request) {
  const { evalSetId, promptVersionIds, pilotCaseId, byoKeyId } = request
  const set = await authorizeEvalSet(actor, evalSetId)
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
  const verdictPromptId =
    !pilot && request.measurement.kind === 'verdict'
      ? request.measurement.promptVersionId
      : undefined
  assert(
    verdictPromptId === undefined || promptVersionIds.includes(verdictPromptId),
    400,
    'Invalid verdict arm',
  )
  const prompts = await loadPrompts(set.classifier_id, promptVersionIds)
  const { rows } = await write<{ id: string; eligible: boolean }>(
    `/* evalRunnerCases */
     SELECT c.id, c.source_visibility IN ('custom','public') AS eligible
     FROM eval_cases c JOIN eval_sets s ON s.id = c.eval_set_id
     WHERE c.eval_set_id = $1 AND s.grader_kind = 'classifier'
       AND ($2::uuid IS NULL OR c.id = $2)
     ORDER BY c.id LIMIT $3`,
    [evalSetId, pilotCaseId ?? null, maxCases + 1],
  )
  assert(rows.length && rows.length <= maxCases, 400, 'No eligible eval suite')
  assert(
    byoKeyId === undefined || (byoKeyId && rows.every(row => row.eligible)),
    403,
    'Private BYO input',
  )
  const jobId = await saveEvalJob(actor, evalSetId, {
    arms: prompts.map(({ id, provider, model }) => ({
      prompt_version_id: id,
      provider,
      model,
      provider_batch_ids: [],
    })),
    caseIds: rows.map(row => row.id),
    verdictPromptId,
    planned,
    pilot,
    keyId: byoKeyId ?? null,
    armIndex: 0,
    round: 1,
    attempts: [],
    phase: 'ready',
  })
  return jobId
}
