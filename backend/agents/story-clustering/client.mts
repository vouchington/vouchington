import { createLiveDecisionClient, createStructuredDecisionBillingHooks } from '@agents/_shared'
import type {
  StructuredDecisionAttemptHooks,
  StructuredDecisionClient,
  StructuredDecisionFetch,
  StructuredDecisionModelSelection,
} from '@modules/structured-decisions'

type StoryClusteringClientOptions = {
  /** The external-provider boundary is injectable only for deterministic tests. */
  fetch?: StructuredDecisionFetch
  /** Tests may avoid process-wide credential mutation; production reads the transport's key. */
  apiKey?: string
}

/**
 * Builds the provider client only for a run that actually has remote work. Shared billing first
 * admits the spend, then the lifecycle's durable attempt reservation runs immediately before the
 * single physical request, so spend per run is capped at the reserved attempts and persisted
 * outcomes short-circuit any replay. Spend is attributed to the `story-clustering` workload and to
 * no post.
 */
export function createStoryClusteringClient(
  input: {
    classifierRunId: string
    selection: StructuredDecisionModelSelection
    beforeAttempt: NonNullable<StructuredDecisionAttemptHooks['beforeAttempt']>
  },
  options: StoryClusteringClientOptions = {},
): StructuredDecisionClient {
  return createLiveDecisionClient(
    input.selection,
    options,
    createStructuredDecisionBillingHooks({
      workload: 'story-clustering',
      classifierRunId: input.classifierRunId,
      postId: null,
      beforeAttempt: input.beforeAttempt,
    }),
  )
}
