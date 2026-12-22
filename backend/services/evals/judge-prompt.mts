import { write, type QueryExecutor } from '@data-stores/psql'
import { resolveTextPromptModel } from '@modules/model-providers/prompt-model'
import assert from 'http-assert'

const STORY_POST_JUDGE_SLUG = 'story-post-judge'

export type LoadedJudgePrompt = {
  id: string
  prompt: string
  provider: 'openai' | 'anthropic' | 'gemini'
  model: string
}

export async function loadJudgePrompt(
  promptVersionId?: string,
  query: QueryExecutor = write,
): Promise<LoadedJudgePrompt> {
  const { rows } = await query<{
    id: string
    prompt: string
    model_class: string
    model_version: string | null
  }>(
    promptVersionId === undefined
      ? `/* evalActiveJudgePrompt */
         SELECT pv.id, pv.prompt, pv.model_class, pv.model_version
         FROM classifier_prompt_versions pv
         JOIN classifiers c ON c.id = pv.classifier_id
         WHERE c.slug = $1
           AND c.activated_at IS NOT NULL AND c.deactivated_at IS NULL AND c.deleted_at IS NULL
           AND pv.activated_at IS NOT NULL AND pv.deactivated_at IS NULL AND pv.deleted_at IS NULL
         ORDER BY pv.id DESC
         LIMIT 1`
      : `/* evalJudgePromptById */
         SELECT pv.id, pv.prompt, pv.model_class, pv.model_version
         FROM classifier_prompt_versions pv
         JOIN classifiers c ON c.id = pv.classifier_id
         WHERE pv.id = $1 AND c.slug = $2
           AND pv.deleted_at IS NULL AND c.deleted_at IS NULL
         LIMIT 1`,
    promptVersionId === undefined
      ? [STORY_POST_JUDGE_SLUG]
      : [promptVersionId, STORY_POST_JUDGE_SLUG],
  )
  const row = rows[0]
  assert(row, promptVersionId === undefined ? 409 : 400, 'Judge prompt unavailable')
  assert(
    row.model_version !== null && row.model_version.trim() !== '',
    400,
    'Judge prompt must pin a model version',
  )
  const selection = resolveTextPromptModel(row.model_class, row.model_version)
  return { id: row.id, prompt: row.prompt, provider: selection.provider, model: selection.model }
}

export async function resolveRunJudge(
  query: QueryExecutor,
  graderKind: string,
  byoKeyId: string | undefined,
  judgePromptVersionId: string | undefined,
  hasQuestions: boolean,
) {
  if (graderKind !== 'story_post') {
    assert(
      judgePromptVersionId === undefined,
      400,
      'Judge prompt is only supported for story_post sets',
    )
    return {}
  }
  assert(byoKeyId === undefined, 400, 'Story post evals do not support personal keys')
  const judgePrompt = await loadJudgePrompt(judgePromptVersionId, query)
  assert(hasQuestions, 400, 'Story post cases require frozen source articles')
  return {
    judge: {
      prompt_version_id: judgePrompt.id,
      provider: judgePrompt.provider,
      model: judgePrompt.model,
    },
    judgeCostMicrounits: 0,
  }
}
