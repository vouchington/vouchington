import assert from 'http-assert'
import { activateClassifierPromptVersion } from '@services/classifiers/activate-classifier-prompt-version'
import { assertPromotableEvalPrompt } from '@services/evals/management'

export async function promoteEvalPrompt(
  actor: string,
  evalSetId: string,
  runId: string,
  promptId: string,
) {
  const { classifierId } = await assertPromotableEvalPrompt(actor, evalSetId, runId, promptId)
  const result = await activateClassifierPromptVersion(actor, {
    classifierId,
    promptVersionId: promptId,
  })
  assert(result.outcome === 'activated', 409, 'Prompt cannot be promoted')
}
