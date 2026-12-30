import { repairEntityBloomKeys } from '@services/entity-cache/repair-entity-keys'
import { enqueueCreatePostEmbedding } from '@queues/gemini-embeddings/enqueues'
import { enqueuePostMentions } from '@queues/post-mentions/enqueues'
import { enqueueClassifierRunDispatcher } from '@queues/ai-agents/enqueues/classifier-run'
import { requestApprovedPostClassifierRuns } from '@services/classifier-runs/run-subjects'
import { TAGGING_CLASSIFIER_SLUG } from '@voucha/types/entities/tagging-classifier'
import { upsertPostElectionVotes } from '@services/elections-votes/post'
import { getDeletedPostByAny, getPostByAny } from '@services/posts/get'
import { createPostModerationContent } from '@services/posts/content'
import { getPostModerationInput } from '@services/posts/moderation-input'
import { isPlatformAccount } from '@services/users/authorization'
import { getPrivateUserByAny } from '@services/users/get'
import { enqueueDetectBanEvasion } from '@queues/moderation-signals/enqueues'
import { isFirstCommunityPost } from '@services/communities/ban-evasion/get'
import { requestCommunityModerationRunForPost } from '@services/communities/publications/moderation-run'
import onError from '@modules/on-error'
import { ReplicaRowMissingError } from '@modules/queue-errors/replica-row-missing'
import { recordCopyrightStaydownExactMatchesForPost } from '@services/copyright-notices/staydown-matches'
import { enqueueLanguageDetection } from '@queues/content-analysis/enqueues'
import {
  admitAutomatedPostModeration,
  beginPostModerationAttempt,
} from '@services/post-clearance/moderation-ledger-attempts'
import { isPostModerationContentCurrent } from '@services/post-clearance/is-moderation-content-current'
import { projectPostClearance } from '@services/post-clearance/check-clearance'
import { autoSubscribePostCreator } from './auto-subscribe-post-creator.mts'
import { handlePostCommentAction } from './comment-actions.mts'
import { recoverPostCreatedEffects } from './post-created-recovery.mts'

/**
 * A post created already approved never passes through the approval decision that requests its
 * classifier runs, so C6 (tagging) is requested here. The durable request is what the sweep
 * recovers from, so this never depends on the tagging classifier's configuration; the dispatcher
 * enqueue only makes the first attempt prompt.
 */
async function requestTaggingForApprovedPost(postId: string): Promise<void> {
  await requestApprovedPostClassifierRuns(postId, [TAGGING_CLASSIFIER_SLUG])
  await enqueueClassifierRunDispatcher({
    classifier: TAGGING_CLASSIFIER_SLUG,
    postId,
    rssFeedItemId: null,
  })
}

export const processPostCreated = async ({ id }: { id: string }) => {
  const post = await getPostByAny(id, { readOnly: false })
  if (!post) return
  await repairEntityBloomKeys('posts', id)
  const bypassCreateModeration = post.clearance_status === 'approved' && post.post_type !== 'story'
  if (post.created_by_id) {
    const creator = await getPrivateUserByAny(post.created_by_id)
    if (creator && !isPlatformAccount(creator)) {
      await upsertPostElectionVotes(post.created_by_id, [{ entityId: post.id, score: 1 }])
    }
    await autoSubscribePostCreator(post, creator)
  }
  await Promise.all([
    recordCopyrightStaydownExactMatchesForPost(post.id),
    enqueueLanguageDetection('post', post.id),
    enqueueCreatePostEmbedding(post.id),
    enqueuePostMentions(post.id),
    !bypassCreateModeration
      ? admitAutomatedPostModeration(post.id)
      : requestTaggingForApprovedPost(post.id),
  ])

  if (post.community_id && post.created_by_id) {
    const isFirst = await isFirstCommunityPost(post.community_id, post.created_by_id, post.id)
    if (isFirst) {
      try {
        await enqueueDetectBanEvasion(post.community_id, post.created_by_id, post.id)
      } catch (err) {
        onError(err instanceof Error ? err : new Error(String(err)))
      }
    }
  }

  await handlePostCommentAction(post)

  await recoverPostCreatedEffects(post)
}

export const processPostUpdated = async ({
  id,
  contentChanged,
}: {
  id: string
  contentChanged?: boolean
}) => {
  const post = contentChanged
    ? await getPostModerationInput(id, { readOnly: false })
    : await getPostByAny(id)
  if (!post) {
    if (contentChanged) return
    throw new ReplicaRowMissingError('post', id)
  }
  await repairEntityBloomKeys('posts', id)

  const content_sha256 = contentChanged ? createPostModerationContent(post).content_sha256 : null
  if (content_sha256) {
    // The producer reset clearance if the edit changed what needs a new decision; a link-only edit,
    // unchanged text or an approved post's saved images sent again keep it. Nothing resets it here, so a replay
    // cannot undo an approval.
    if (!(await isPostModerationContentCurrent(id, content_sha256))) return
    // A published or waiting post: apply a stored verdict on this text, or request a C8 run for it.
    await requestCommunityModerationRunForPost(id, 'edit')
  }

  await Promise.all([
    recordCopyrightStaydownExactMatchesForPost(id),
    enqueueLanguageDetection('post', id),
    enqueueCreatePostEmbedding(post.id),
    contentChanged
      ? admitAutomatedPostModeration(id)
      : beginPostModerationAttempt(id, 'openai_omni'),
    enqueuePostMentions(id),
  ])
  // Content that returns to an already checked version has no job left to run, so its stored results
  // decide here, after the community's stored verdict above has been applied.
  if (content_sha256) await projectPostClearance(id, content_sha256)

  await handlePostCommentAction(post)
}

export const processPostDeleted = async ({ id }: { id: string }) => {
  const post = await getDeletedPostByAny(id)
  if (!post) throw new ReplicaRowMissingError('deleted post', id)
  await handlePostCommentAction(post)
}
