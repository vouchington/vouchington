import { getImageByAny } from '@services/images/get'
import { getImageModerationUrl } from '@services/images/s3'
import { enqueueCreateImageEmbeddingsBatch } from '@queues/gemini-embeddings-batch/enqueues'
import { read, write, beginTransaction, withPrimaryReads } from '@data-stores/psql'
import onError from '@modules/on-error'
import sql from 'sql-template-strings'
import { deleteFlaggedImage } from './delete-flagged.mts'
import { createOpenAIModeration } from './request.mts'
import { publishTerminalImageState } from './terminal-image-state.mts'

export async function upsertImageOpenAIModeration(imageId: string) {
  // The job follows the upload. A lagging replica would skip moderation of the new image.
  const image = await withPrimaryReads(() => getImageByAny(imageId))
  if (!image) {
    return {
      skipped: true,
      reason: 'image_not_found',
    }
  }

  if (image.deleted_at) {
    return {
      skipped: true,
      reason: 'image_already_deleted',
    }
  }

  const isUpToDate = await isImageOpenAIModerationUpToDate(imageId)
  if (isUpToDate) {
    if (image.is_flagged_by_openai_omni_moderation === true) {
      await publishTerminalImageState(imageId, true)
      await deleteFlaggedImage(imageId)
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
    const applied = await applyImageOpenAIModerationResults(
      imageId,
      existing.results,
      existing.flagged,
    )

    if (applied) {
      // Publish terminal state before delete so SSE subscribers always receive it even if
      // the cleanup step throws (ready=true for clean, blocked=true for flagged).
      await publishTerminalImageState(imageId, existing.flagged)

      /* c8 ignore next 2 -- sha_256 is unique; cross-row reuse is retained defensively */
      if (existing.flagged) {
        await deleteFlaggedImage(imageId)
      } else {
        void enqueueImageEmbeddingsBatch()
      }

      return {
        results: existing.results,
        flagged: existing.flagged,
        reused: true,
      }
    }
  }

  const imageUrl = await getImageModerationUrl(image.s3_key)

  const results = await createOpenAIModeration([], [imageUrl])
  const flagged = results.some(result => result.flagged)

  const applied = await applyImageOpenAIModerationResults(imageId, results, flagged)
  if (!applied) {
    return {
      skipped: true,
      reason: 'image_changed',
    }
  }

  // Publish terminal state before delete so SSE subscribers always receive it even if
  // the cleanup step throws (ready=true for clean, blocked=true for flagged).
  await publishTerminalImageState(imageId, flagged)

  if (flagged) {
    await deleteFlaggedImage(imageId)
  } else {
    void enqueueImageEmbeddingsBatch()
  }

  return {
    results,
    flagged,
  }
}

async function enqueueImageEmbeddingsBatch(): Promise<void> {
  try {
    await enqueueCreateImageEmbeddingsBatch()
  } catch (err) {
    onError(err instanceof Error ? err : new Error(String(err)))
  }
}

async function applyImageOpenAIModerationResults(
  imageId: string,
  results: unknown,
  flagged: boolean,
): Promise<boolean> {
  await using transaction = await beginTransaction()
  const { rows } = await transaction(sql`/* applyImageOpenAIModerationResults */
    UPDATE images
    SET openai_omni_moderation_results = ${JSON.stringify(results)}::jsonb,
        is_flagged_by_openai_omni_moderation = ${flagged},
        openai_omni_moderation_created_at = NOW()
    WHERE id = ${imageId}
      AND deleted_at IS NULL
    RETURNING id
  `)

  await transaction.commit()
  return rows.length > 0
}

async function isImageOpenAIModerationUpToDate(imageId: string): Promise<boolean> {
  // A lagging replica would repeat the paid moderation call after a result was stored.
  const { rows } = await write(sql`/* isImageOpenAIModerationUpToDate */
    SELECT 1
    FROM images
    WHERE id = ${imageId}
      AND openai_omni_moderation_results IS NOT NULL
      AND is_flagged_by_openai_omni_moderation IS NOT NULL
      AND openai_omni_moderation_created_at IS NOT NULL
  `)

  return rows.length > 0
}

async function findExistingImageOpenAIModeration(
  sha256: Buffer | null,
): Promise<{ results: unknown; flagged: boolean } | null> {
  const { rows } = await read<{
    openai_omni_moderation_results: unknown
    is_flagged_by_openai_omni_moderation: boolean
  }>(sql`/* findExistingImageOpenAIModeration */
    SELECT openai_omni_moderation_results, is_flagged_by_openai_omni_moderation
    FROM images
    WHERE sha_256 = ${sha256}
      AND openai_omni_moderation_results IS NOT NULL
      AND is_flagged_by_openai_omni_moderation IS NOT NULL
    LIMIT 1
  `)

  if (rows.length === 0) return null

  return {
    results: rows[0].openai_omni_moderation_results,
    flagged: rows[0].is_flagged_by_openai_omni_moderation,
  }
}
