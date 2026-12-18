import type { EvalActor } from '@services/evals/authorization'
import assert from 'http-assert'
import { setClassifierCandidateThreshold } from '@services/classifiers/change-classifier-candidate-threshold'
import { resolveApplicableEvalRunThreshold } from '@services/evals/results'

export async function applyEvalRunThreshold(
  actor: EvalActor,
  evalSetId: string,
  runId: string,
  promptId: string,
  candidateId: string,
) {
  const { classifierId, suggestion } = await resolveApplicableEvalRunThreshold(
    actor,
    evalSetId,
    runId,
    promptId,
    candidateId,
  )
  const result = await setClassifierCandidateThreshold(
    actor.id,
    { classifierId, candidateId, expectedPromptId: promptId },
    suggestion,
  )
  assert(
    result.outcome === 'changed' || result.outcome === 'unchanged',
    409,
    'Threshold unavailable for this candidate and prompt',
  )
  return result
}
