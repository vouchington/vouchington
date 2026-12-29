import { createPostClassifierClient, executePostClassifierRun } from '@agents/post-classifier'
import { enqueueReconcilePostNotifications } from '@queues/notifications/enqueues'
import { randomUUID } from 'node:crypto'
import {
  createPostClassifierRunAdapter,
  type PostClassifierConfiguration,
  type PostClassifierEffects,
} from '@services/post-classifier'
import { getPostModerationInput } from '@services/posts/moderation-input'
import type { ClassifierRunRegistration } from './classifier-run-handler.mts'

/**
 * C5: the only worker code the post classifier owns. The shared classifier-run lifecycle claims,
 * caps, fails and completes the run; this loads the post and builds C5's input.
 */
export function createPostClassifierRegistration(): ClassifierRunRegistration<
  PostClassifierConfiguration,
  never,
  PostClassifierEffects
> {
  const adapter = createPostClassifierRunAdapter()
  return {
    adapter,
    async execute(lease, { maxAttempts, signal }) {
      const post = lease.subject.postId
        ? await getPostModerationInput(lease.subject.postId, { readOnly: false })
        : null
      if (!post) return 'stale'
      const remote = lease.resolved.configuration.remote
      return executePostClassifierRun(
        { adapter, post, lease, maxAttempts, signal },
        {
          createClient: hooks => {
            return createPostClassifierClient({
              postId: post.id,
              communityId: post.community_id,
              // The active prompt version row's transport and model, pinned in the run configuration.
              selection: {
                provider: remote.modelProvider,
                model: remote.modelName,
              },
              classifierRunId: hooks.classifierRunId,
              beforeAttempt: hooks.beforeAttempt,
            })
          },
        },
      )
    },
    async afterCompleted(subject) {
      if (subject.postId) await enqueueReconcilePostNotifications(subject.postId, randomUUID())
    },
  }
}
