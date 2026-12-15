import { write, type QueryExecutor } from '@data-stores/psql'
import type { ModelSelection } from '@modules/model-providers'
import { resolvePromptModel } from '@modules/model-providers/prompt-model'
import assert from 'http-assert'
import { isValidScoreCriteria, type ScoreCriterion } from './case-candidates.mts'

export type ClassifierEvalPrimitive = 'noul' | 'choice' | 'score'

export type Prompt = (ModelSelection | { provider: 'typesafe'; model: string }) & {
  community_prompt: boolean
  primitive: ClassifierEvalPrimitive | 'agent' | 'generate'
  candidate_kind: 'topic' | 'story' | 'community_prompt'
  id: string
  prompt: string
  lower_threshold: number
  upper_threshold: number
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
     SELECT p.id, p.prompt, p.model_class, p.model_version,
       p.default_lower_threshold::float8 AS lower_threshold,
       p.default_upper_threshold::float8 AS upper_threshold,
       c.primitive,
       c.candidate_kind,
       (c.candidate_kind = 'community_prompt') AS community_prompt
     FROM classifier_prompt_versions p
     JOIN classifiers c ON c.id = p.classifier_id
     WHERE p.classifier_id = $1 AND p.id = ANY($2::uuid[]) AND p.deleted_at IS NULL AND c.deleted_at IS NULL
     ORDER BY array_position($2::uuid[], p.id) LIMIT $3`,
    [classifierId, ids, ids.length],
  )
  assert(rows.length === ids.length, 400, 'Unsupported eval prompt')
  return rows.map(({ model_class, model_version, ...prompt }) => {
    const selection =
      model_class === 'typesafe/jev'
        ? { provider: 'typesafe' as const, model: `jev-${model_version?.trim() || '1.13'}` }
        : resolvePromptModel(model_class, model_version)
    return { ...prompt, ...selection }
  })
}

export type AdmissionPrompt = {
  primitive: ClassifierEvalPrimitive | 'agent' | 'generate'
  prompt: string
}

export type AdmissionCase = {
  candidate_snapshot: { key: string; candidateId?: string; criteria?: readonly ScoreCriterion[] }[]
  expected_labels: string[]
}

export function assertClassifierAdmissionInputs(
  prompts: readonly AdmissionPrompt[],
  cases: readonly AdmissionCase[],
): void {
  assert(
    prompts.every(
      prompt =>
        prompt.primitive === 'noul' ||
        prompt.primitive === 'choice' ||
        prompt.primitive === 'score',
    ),
    400,
    'Unsupported classifier primitive',
  )
  const primitive = prompts[0]?.primitive
  if (primitive === 'score') {
    for (const row of cases) {
      for (const candidate of row.candidate_snapshot) {
        assert(
          candidate.criteria === undefined || isValidScoreCriteria(candidate.criteria),
          400,
          'Invalid score criteria',
        )
      }
    }
    return
  }
  if (primitive !== 'choice') return
  assert(
    prompts.every(prompt => !prompt.prompt.includes('{{candidate}}')),
    400,
    'Choice classifier prompt cannot contain {{candidate}}',
  )
  for (const row of cases) {
    const keys = new Set(row.candidate_snapshot.map(candidate => candidate.key))
    assert(
      row.candidate_snapshot.length > 0 &&
        !keys.has('none') &&
        row.expected_labels.length <= 1 &&
        row.expected_labels.every(label => label === 'none' || keys.has(label)),
      400,
      'Invalid choice eval case',
    )
  }
}

export function assertAdmissionCaseInputs(
  graderKind: string,
  prompts: readonly Prompt[],
  cases: readonly (AdmissionCase & { source_visibility: string; has_questions: boolean })[],
  hasPersonalKey: boolean,
): void {
  if (graderKind === 'classifier') assertClassifierAdmissionInputs(prompts, cases)
  if (hasPersonalKey) {
    assert(
      cases.every(row => row.source_visibility === 'public' || row.source_visibility === 'custom'),
      403,
      'Personal keys require public content or custom text',
    )
  }
  const needsQuestions = graderKind === 'story_choice' || graderKind === 'classifier'
  if (needsQuestions) {
    assert(
      cases.every(row => row.has_questions),
      400,
      'Supply frozen candidate questions for every Decisions case',
    )
  }
}
