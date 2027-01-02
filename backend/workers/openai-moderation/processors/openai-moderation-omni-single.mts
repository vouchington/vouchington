import {
  type PostModerationReconciliationData,
  OPENAI_MODERATION_BACKFILL_IMAGES_JOB,
  OPENAI_MODERATION_BACKFILL_POSTS_JOB,
  OPENAI_MODERATION_DELETE_FLAGGED_HASH_JOB,
  OPENAI_MODERATION_IMAGE_JOB,
  OPENAI_MODERATION_MEDIA_JOB,
  OPENAI_MODERATION_POST_JOB,
  OPENAI_MODERATION_RECONCILE_IMAGE_QUARANTINES_JOB,
  OPENAI_MODERATION_RECONCILE_POST_MODERATION_JOB,
} from '@queues/background/enqueues/openai-moderation-jobs'
import {
  upsertPostOpenAIModeration,
  upsertImageOpenAIModeration,
  markPostOpenAIModerationNoContent,
  listUnmoderatedPostIdPage,
  listUnmoderatedImageIdPage,
  type BackfillIdPage,
  reconcilePendingImageQuarantines,
} from '@services/openai-moderation'
import { moderateMediaUpload } from '@services/openai-moderation/media'
import { processFlaggedImageHashPage } from '@services/openai-moderation/delete-flagged'
import { getPostModerationInput } from '@services/posts/moderation-input'
import type { Job } from 'glide-mq'
import { handleOpenAIRateLimit } from '@modules/openai-utils/rate-limit'
import {
  checkPostClearance,
  commitCurrentPostModerationVersions,
  enqueueBulkPostModerationRecovery,
  readCurrentAutomatedPostModerationAttempt,
  reconcilePostModerationWork,
} from '@services/post-clearance'
import { enqueueReconcilePostNotifications } from '@queues/notifications/enqueues'
import {
  enqueueDeleteFlaggedImageHashPage,
  enqueueReconcilePostModerationContinuation,
  enqueueBackfillImageModerationContinuation,
  enqueueBackfillPostModerationContinuation,
  enqueueCreateImageModerationBatch,
} from '@queues/openai-moderation/enqueues'

type OpenAIModerationJobData = {
  id?: string
  versionId?: string
  afterId?: string
  sha256Hex?: string
} & PostModerationReconciliationData

export async function handleOpenAIModerationOmniSingleJob(
  job: Job<OpenAIModerationJobData>,
  scope?: { postIds?: readonly string[] },
): Promise<unknown> {
  try {
    switch (job.name) {
      case OPENAI_MODERATION_POST_JOB.name:
        return await moderatePostVersion(job.data.versionId)
      case OPENAI_MODERATION_IMAGE_JOB.name: {
        if (!job.data.id) throw new Error('Image job requires id in job.data')
        const result = await upsertImageOpenAIModeration(job.data.id, {
          enqueueContinuation: enqueueDeleteFlaggedImageHashPage,
        })
        return { success: true, ...result }
      }
      case OPENAI_MODERATION_MEDIA_JOB.name: {
        if (!job.data.id) throw new Error('Media job requires id in job.data')
        await moderateMediaUpload(job.data.id)
        return { success: true }
      }
      case OPENAI_MODERATION_BACKFILL_POSTS_JOB.name:
        return await runBackfillPage(job.data.afterId, {
          listPage: listUnmoderatedPostIdPage,
          enqueueBatch: enqueueUnmoderatedPostModeration,
          enqueueContinuation: enqueueBackfillPostModerationContinuation,
        })
      case OPENAI_MODERATION_BACKFILL_IMAGES_JOB.name:
        return await runBackfillPage(job.data.afterId, {
          listPage: listUnmoderatedImageIdPage,
          enqueueBatch: enqueueCreateImageModerationBatch,
          enqueueContinuation: enqueueBackfillImageModerationContinuation,
        })
      case OPENAI_MODERATION_RECONCILE_IMAGE_QUARANTINES_JOB.name:
        return await reconcilePendingImageQuarantines({
          enqueueContinuation: enqueueDeleteFlaggedImageHashPage,
        })
      case OPENAI_MODERATION_DELETE_FLAGGED_HASH_JOB.name: {
        if (!job.data.sha256Hex) throw new Error('Flagged hash job requires sha256Hex in job.data')
        const deleted = await processFlaggedImageHashPage({
          sha256Hex: job.data.sha256Hex,
          ...(job.data.afterId ? { afterId: job.data.afterId } : {}),
          enqueueContinuation: enqueueDeleteFlaggedImageHashPage,
        })
        return { success: deleted }
      }
      case OPENAI_MODERATION_RECONCILE_POST_MODERATION_JOB.name: {
        const postIds = scope?.postIds ?? job.data.postIds
        const reconciliation = await reconcilePostModerationWork(
          undefined,
          postIds,
          job.data.cursor,
        )
        await Promise.all([
          enqueueBulkPostModerationRecovery(
            reconciliation.due.map(row => ({ versionId: row.version_id, source: row.source })),
          ),
          ...reconciliation.exhausted_post_ids.map(checkPostClearance),
        ])
        if (reconciliation.nextCursor)
          await enqueueReconcilePostModerationContinuation(reconciliation.nextCursor, postIds)
        return {
          hasMore: reconciliation.hasMore,
          enqueued: reconciliation.due.length,
          moved_to_review: reconciliation.exhausted_post_ids.length,
        }
      }
      default:
        throw new Error(`Unknown job type: ${job.name}`)
    }
  } catch (err: unknown) {
    return handleOpenAIRateLimit(err)
  }
}

async function moderatePostVersion(versionId: string | undefined): Promise<unknown> {
  if (!versionId) throw new Error('Post job requires versionId in job.data')
  const attempt = await readCurrentAutomatedPostModerationAttempt(versionId, 'openai_omni')
  if (!attempt) return { success: true, applied: false }
  const post = await getPostModerationInput(attempt.post_id, { readOnly: false })
  if (!post) return { success: true, applied: false }
  const result = await upsertPostOpenAIModeration(post, { readOnly: false, attempt })
  if (result.skipped && result.reason === 'content_changed') {
    return { success: true, applied: false }
  }
  await enqueueReconcilePostNotifications(post.id, attempt.id)
  /* v8 ignore start -- valid post rows require text content; service-level tests cover direct no-content handling */
  if (result.skipped && result.reason === 'no_content_to_moderate') {
    await markPostOpenAIModerationNoContent(post.id, attempt)
  }
  /* v8 ignore stop */
  await checkPostClearance(post.id)
  return { success: true }
}

async function enqueueUnmoderatedPostModeration(postIds: readonly string[]): Promise<void> {
  const versions = await commitCurrentPostModerationVersions(postIds)
  await enqueueBulkPostModerationRecovery(
    versions.map(version => ({ versionId: version.id, source: 'openai_omni' as const })),
  )
}

// One bounded page per dispatcher run. The continuation ranks behind the moderation jobs this page
// just enqueued, so no more than one page of them ever waits.
async function runBackfillPage(
  afterId: string | undefined,
  page: {
    listPage: (afterId?: string) => Promise<BackfillIdPage>
    enqueueBatch: (ids: string[]) => Promise<unknown>
    enqueueContinuation: (afterId: string) => Promise<unknown>
  },
): Promise<{ enqueued: number; hasMore: boolean }> {
  const { ids, hasMore } = await page.listPage(afterId)
  await page.enqueueBatch(ids)
  if (hasMore) await page.enqueueContinuation(ids.at(-1)!)
  return { enqueued: ids.length, hasMore }
}
