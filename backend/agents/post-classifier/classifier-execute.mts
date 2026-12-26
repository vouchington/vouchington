import {
  executeClassifierRun,
  type ClassifierRunExecution,
  type ClassifierRunProviderHooks,
} from '@agents/classifier-runs'
import type { StructuredDecisionClient } from '@modules/structured-decisions'
import type { ClassifierRunLease } from '@services/classifier-runs'
import type {
  PostClassifierConfiguration,
  PostClassifierRunAdapter,
} from '@services/post-classifier'
import { createPostModerationContent } from '@services/posts/content'
import { buildPostClassifierInput } from './classifier-input.mts'

/**
 * Runs one leased C5 run. The shared classifier-run lifecycle reserves and caps the provider
 * attempt, records terminal failures and persists outcomes. This builds the provider input.
 */
export async function executePostClassifierRun(
  input: {
    adapter: PostClassifierRunAdapter
    post: Parameters<typeof buildPostClassifierInput>[0]
    lease: ClassifierRunLease<PostClassifierConfiguration>
    maxAttempts: number
    signal: AbortSignal
  },
  dependencies: {
    createClient: (hooks: ClassifierRunProviderHooks) => StructuredDecisionClient
  },
): Promise<ClassifierRunExecution> {
  const { adapter, post, lease } = input
  if (post.id !== lease.subject.postId) return 'stale'
  const content = createPostModerationContent(post)
  if (!content.content_sha256.equals(lease.inputSha256)) return 'stale'
  return executeClassifierRun(
    adapter,
    { lease, maxAttempts: input.maxAttempts, signal: input.signal },
    {
      buildRemoteInput: currentLease =>
        buildPostClassifierInput(post, currentLease.resolved.configuration),
      createClient: dependencies.createClient,
    },
  )
}
