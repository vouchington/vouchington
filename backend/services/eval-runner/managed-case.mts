import { addEvalCase } from '@services/evals'
import type { EvalActor } from '@services/evals/authorization'
import { captureStoryCandidates } from './story-choice-cases.mts'
import { captureStoryPost } from './story-post-cases.mts'
import { captureTopics } from './topic-cases.mts'

/** freezeEvalCase selects one capture from the authorized set, never from the request. */
export function addManagedEvalCase(actor: EvalActor, input: Parameters<typeof addEvalCase>[1]) {
  return addEvalCase(
    actor,
    input,
    undefined,
    captureTopics,
    captureStoryPost,
    captureStoryCandidates,
  )
}
