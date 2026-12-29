import { getImageByIdFromPrimary } from '@services/images/get'
import { getImageModerationUrl } from '@services/images/s3'
import { enqueueCreateImageEmbeddingsBatch } from '@queues/gemini-embeddings-batch/enqueues'
import onError from '@modules/on-error'
import { deleteFlaggedImage } from './delete-flagged.mts'
import {
  applyImageOpenAIModerationResults,
  findExistingImageOpenAIModeration,
  isImageOpenAIModerationUpToDate,
} from './image-moderation-queries.mts'
import { createOpenAIModeration } from './request.mts'
import { publishTerminalImageState } from './terminal-image-state.mts'

type ModerationOptions = {
  enqueueContinuation?: (data: { sha256Hex: string; afterId: string }) => Promise<unknown>
}

export async function upsertImageOpenAIModeration(
  imageId: string,
  options?: ModerationOptions,
): Promise<{
  skipped?: boolean
  reason?: string
  results?: unknown
  flagged?: boolean
  reused?: boolean
}> {
  // The job follows the upload. A lagging replica would skip moderation of the new image.
  const image = await getImageByIdFromPrimary(imageId, true, { includeQuarantinePending: true })
  if (!image) {
    return {
      skipped: true,
      reason: 'image_not_found',
    }
  }

  if (image.deleted_at) {
    // A crash halfway through flagged deletion must still finish removing sibling rows by hash.
    if (image.is_flagged_by_openai_omni_moderation === true) {
      await publishTerminalImageState(imageId, true)
      await deleteFlaggedImage(imageId, options)
      return {
        skipped: true,
        reason: 'already_moderated_flagged',
      }
    }
    return {
      skipped: true,
      reason: 'image_already_deleted',
    }
  }

  const isUpToDate = await isImageOpenAIModerationUpToDate(imageId)
  if (isUpToDate) {
    if (image.is_flagged_by_openai_omni_moderation === true) {
      await publishTerminalImageState(imageId, true)
      await deleteFlaggedImage(imageId, options)
      return {
        skipped: true,
        reason: 'already_moderated_flagged',
      }
    }

    return {
      skipped: true,
      reason: 'already_moderated',
    }
  }

  const existing = await findExistingImageOpenAIModeration(image.sha_256)
  if (existing) {
    const outcome = await finishWithVerdict(
      imageId,
      image.sha_256,
      existing.results,
      existing.flagged,
      options,
    )
    if (outcome) return { ...outcome, reused: true }
  }

  const imageUrl = await getImageModerationUrl(image.s3_key)
  const results = await createOpenAIModeration([], [imageUrl])
  const flagged = results.some(result => result.flagged)

  const outcome = await finishWithVerdict(imageId, image.sha_256, results, flagged, options)
  if (!outcome) {
    return {
      skipped: true,
      reason: 'image_changed',
    }
  }
  return outcome
}

async function finishWithVerdict(
  imageId: string,
  sha256: Buffer | null,
  results: unknown,
  flagged: boolean,
  options?: ModerationOptions,
): Promise<{ results: unknown; flagged: boolean } | null> {
  const applied = await applyImageOpenAIModerationResults(imageId, results, flagged)
  if (!applied && !flagged) {
    // Another row with this hash may have committed a flagged verdict while OpenAI ran.
    const existingFlagged = await findExistingImageOpenAIModeration(sha256)
    if (existingFlagged?.flagged) {
      const flaggedApplied = await applyImageOpenAIModerationResults(
        imageId,
        existingFlagged.results,
        true,
      )
      if (!flaggedApplied) return null
      await publishTerminalImageState(imageId, true)
      await deleteFlaggedImage(imageId, options)
      return { results: existingFlagged.results, flagged: true }
    }
    return null
  }
  if (!applied) return null

  // Publish terminal state before delete so SSE subscribers always receive it even if
  // the cleanup step throws (ready=true for clean, blocked=true for flagged).
  await publishTerminalImageState(imageId, flagged)

  if (flagged) {
    await deleteFlaggedImage(imageId, options)
  } else {
    void enqueueImageEmbeddingsBatch()
  }

  return { results, flagged }
}

async function enqueueImageEmbeddingsBatch(): Promise<void> {
  try {
    await enqueueCreateImageEmbeddingsBatch()
  } catch (err) {
    onError(err instanceof Error ? err : new Error(String(err)))
  }
}
