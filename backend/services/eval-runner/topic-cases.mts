import type { TopicCapture } from '@services/evals/topic-case'
import type { EvalActor } from '@services/evals/authorization'
import { captureAutotaggerCandidateTopicIds } from '@services/autotagger/candidates'
import { readAutotaggerCandidateTopics } from '@services/autotagger/read-candidate-topics'
import { write } from '@data-stores/psql'
import { addEvalCase } from '@services/evals'

export const captureTopics: TopicCapture = async source => {
  const ids = await captureAutotaggerCandidateTopicIds(
    write,
    source.kind === 'post'
      ? { postId: source.id, rssFeedItemId: null }
      : { postId: null, rssFeedItemId: source.id },
  )
  const topics = await readAutotaggerCandidateTopics(ids ?? [])
  return topics
}

/** Resolve the live slate only after case authorization, before storing the snapshot. */
export function addEvalCaseWithTopics(
  actor: EvalActor,
  input: Parameters<typeof addEvalCase>[1],
  enqueue?: Parameters<typeof addEvalCase>[2],
) {
  return addEvalCase(actor, input, enqueue, captureTopics)
}
