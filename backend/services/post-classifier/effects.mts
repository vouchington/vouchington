import type { OwnedTransaction } from '@data-stores/psql'
import '@services/elections-votes/entity-relation/register-election-vote-handler'
import type { ClassifierRunLease, ClassifierRunOutcomes } from '@services/classifier-runs'
import { applyTopicClassifierDecisionRelations } from '@services/classifiers/topic-relation-actions'
import type { PostClassifierConfiguration } from './run-configuration.mts'

type Lease = ClassifierRunLease<PostClassifierConfiguration>
type Outcomes = ClassifierRunOutcomes<never>

export type PostClassifierEffects = {
  /** Topics newly tagged onto the post by this run. */
  addedTopicIds: readonly string[]
}

/**
 * Applies the durable C5 outcomes to the post they classified, as that post's own `category` topic
 * relations and the classifier actor's votes on them, in the completion transaction (so a retry only
 * sees the run incomplete or fully applied). Classifier accounts vote only on entity relations, so
 * no topic election vote is written.
 *
 * A positive result creates the relation when it is absent and votes
 * +1, while a neutral or negative result votes 0 or -1 only on an already live relation and never
 * creates one (a soft-deleted relation is never resurrected).
 */
export async function applyPostClassifierEffects(
  query: OwnedTransaction,
  lease: Lease,
  outcomes: Outcomes,
): Promise<PostClassifierEffects> {
  if (lease.subject.postId === null) throw new Error('post classifier run must have a post subject')
  const remoteQuestions = lease.resolved.configuration.remote.questions
  if (!outcomes.remoteDecision) return { addedTopicIds: [] }
  return applyTopicClassifierDecisionRelations(
    {
      decision: outcomes.remoteDecision,
      subject: lease.subject,
      sharedActorId: lease.resolved.actorId,
      expectedBindings: remoteQuestions.map(question => ({
        topicId: question.topicId,
        storedCandidateId: question.candidateId,
      })),
    },
    query,
  )
}
