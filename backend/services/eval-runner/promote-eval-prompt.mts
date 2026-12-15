import assert from 'http-assert'
import { activateClassifierPromptVersion } from '@services/classifiers/activate-classifier-prompt-version'
import { assertPromotableEvalPrompt } from '@services/evals/management'

export async function promoteEvalPrompt(
  currentUserId: string,
  evalSetId: string,
  runId: string,
  promptId: string,
) {
  const { classifierId } = await assertPromotableEvalPrompt(
    currentUserId,
    evalSetId,
    runId,
    promptId,
  )
  const result = await activateClassifierPromptVersion(currentUserId, {
    classifierId,
    promptVersionId: promptId,
  })
  assert(result.outcome === 'activated', 409, 'Prompt cannot be promoted')
}
