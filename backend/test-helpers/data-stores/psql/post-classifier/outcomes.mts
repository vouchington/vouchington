import type { PersistClassifierDecisionInput } from '../../../../services/classifiers/types.mts'
import type { PostClassifierExecutionFixture } from './execution.mts'

/** The probability that maps to +1 (`true`), -1 (`false`) or 0 (`'neutral'`) for these bounds. */
function probabilityFor(result: boolean | 'neutral', lower: number, upper: number): number {
  if (result === 'neutral') return (lower + upper) / 2
  return result ? (upper + 1) / 2 : lower / 2
}

/**
 * A complete C3 decision for the run's reserved batch where every question answers the same way:
 * positive (`true`, +1), negative (`false`, -1) or neutral (`'neutral'`, 0).
 */
export function remoteDecisionFor(
  setup: PostClassifierExecutionFixture,
  result: boolean | 'neutral',
): PersistClassifierDecisionInput | undefined {
  const remote = setup.lease.resolved.configuration.remote
  if (!setup.lease.decisionBatchId) return undefined
  return {
    batchId: setup.lease.decisionBatchId,
    classifierId: remote.classifierId,
    promptVersionId: remote.promptVersionId,
    scope: { scopeCategory: 'global', scopeCommunityId: null },
    subject: { postId: setup.post.id, rssFeedItemId: null },
    calls: [
      {
        shardOrdinal: 0,
        results: remote.questions.map(question => ({
          candidateKind: 'topic' as const,
          topicId: question.topicId,
          storedCandidateId: question.candidateId,
          probability: probabilityFor(result, question.lower, question.upper),
          rawResponse: { type: 'noul', result },
        })),
      },
    ],
  }
}
