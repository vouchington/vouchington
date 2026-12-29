import { getImageByIdFromPrimary } from '@services/images/get'
import * as imageS3 from '@services/images/s3'
import { enqueueCreateImageEmbeddingsBatch } from '@queues/gemini-embeddings-batch/enqueues'
import { write } from '@data-stores/psql'
import onError from '@modules/on-error'
import sql from 'sql-template-strings'
import { deleteFlaggedImage } from './delete-flagged.mts'
import {
  applyImageOpenAIModerationResults,
  findExistingImageOpenAIModeration,
  isImageOpenAIModerationUpToDate,
  loadHashQuarantineState,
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
  if (!image) return { skipped: true, reason: 'image_not_found' }

  if (image.deleted_at) {
    // A crash halfway through flagged deletion must still finish removing sibling rows by hash
    // and retry any late CSAM quarantine copy on this deleted row.
    if (image.is_flagged_by_openai_omni_moderation === true) {
      await Promise.all([
        handleLateQuarantineIfDeleted(image, image.openai_omni_moderation_results),
        publishTerminalImageState(imageId, true),
      ])
      await deleteFlaggedImage(imageId, options)
      return { skipped: true, reason: 'already_moderated_flagged' }
    }
    return { skipped: true, reason: 'image_already_deleted' }
  }

  const isUpToDate = await isImageOpenAIModerationUpToDate(imageId)
  if (isUpToDate) {
    if (image.is_flagged_by_openai_omni_moderation === true) {
      await publishTerminalImageState(imageId, true)
      await deleteFlaggedImage(imageId, options)
      return { skipped: true, reason: 'already_moderated_flagged' }
    }
    return { skipped: true, reason: 'already_moderated' }
  }

  const existing = await findExistingImageOpenAIModeration(image.sha_256)
  if (existing) {
    const outcome = await finishWithVerdict(image, existing.results, existing.flagged, options)
    if (outcome) return { ...outcome, reused: true }
  }

  const imageUrl = await imageS3.getImageModerationUrl(image.s3_key)
  const results = await createOpenAIModeration([], [imageUrl])
  const flagged = results.some(result => result.flagged)

  const outcome = await finishWithVerdict(image, results, flagged, options)
  if (!outcome) return { skipped: true, reason: 'image_changed' }
  return outcome
}

async function finishWithVerdict(
  image: { id: string; sha_256: Buffer | null; s3_key: string },
  results: unknown,
  flagged: boolean,
  options?: ModerationOptions,
): Promise<{ results: unknown; flagged: boolean } | null> {
  const applied = await applyImageOpenAIModerationResults(image.id, results, flagged)
  if (!applied && !flagged) {
    // Another row with this hash may have committed a flagged verdict while OpenAI ran.
    const existingFlagged = await findExistingImageOpenAIModeration(image.sha_256)
    if (existingFlagged?.flagged) {
      const flaggedApplied = await applyImageOpenAIModerationResults(
        image.id,
        existingFlagged.results,
        true,
      )
      if (!flaggedApplied) return null
      await publishTerminalImageState(image.id, true)
      await deleteFlaggedImage(image.id, options)
      return { results: existingFlagged.results, flagged: true }
    }
    return null
  }
  if (!applied) return null

  if (flagged) {
    await Promise.all([
      handleLateQuarantineIfDeleted(image, results),
      publishTerminalImageState(image.id, true),
    ])
    await deleteFlaggedImage(image.id, options)
  } else {
    await publishTerminalImageState(image.id, false)
    void enqueueImageEmbeddingsBatch()
  }
  return { results, flagged }
}

async function handleLateQuarantineIfDeleted(
  image: { id: string; sha_256: Buffer | null; s3_key: string },
  results: unknown,
): Promise<void> {
  const hasCsam =
    Array.isArray(results) &&
    results.some(
      (entry: { categories?: Record<string, boolean> }) =>
        entry.categories?.['sexual/minors'] === true,
    )
  if (!hasCsam) return
  const current = await getImageByIdFromPrimary(image.id, true, { includeQuarantinePending: true })
  if (!current?.deleted_at || current.quarantined_at) return
  if (image.sha_256) {
    const state = await loadHashQuarantineState(image.sha_256, image.s3_key)
    if (state.alreadyQuarantinedForKey) {
      await write(sql`/* confirmLateDeletedImageQuarantineFromSibling */
        UPDATE images
        SET quarantine_pending_at = COALESCE(quarantine_pending_at, NOW()),
            quarantined_at = COALESCE(quarantined_at, NOW()),
            quarantine_s3_key = ${image.s3_key},
            upload_source_deleted_at = NULL
        WHERE id = ${image.id}
      `)
      return
    }
  }
  await write(sql`/* markLateDeletedImageQuarantinePending */
    UPDATE images
    SET quarantine_pending_at = COALESCE(quarantine_pending_at, NOW())
    WHERE id = ${image.id}
  `)
  try {
    await imageS3.copyImageToQuarantine({ s3_key: image.s3_key })
  } catch (err) {
    if (isMissingS3ObjectError(err)) {
      await write(sql`/* clearMissingLateDeletedImageQuarantinePending */
        UPDATE images
        SET quarantine_pending_at = NULL
        WHERE id = ${image.id} AND quarantined_at IS NULL
      `)
      onError(err instanceof Error ? err : new Error(String(err)))
      return
    }
    throw err
  }
  // Clear upload_source_deleted_at so the staged sweep retries retiring the storage object
  // if this deleted row was the last holder keeping it active.
  await write(sql`/* confirmLateDeletedImageQuarantine */
    UPDATE images
    SET quarantined_at = COALESCE(quarantined_at, NOW()),
        quarantine_s3_key = ${image.s3_key},
        upload_source_deleted_at = NULL
    WHERE id = ${image.id}
  `)
}

function isMissingS3ObjectError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const record = err as {
    name?: string
    Code?: string
    $metadata?: { httpStatusCode?: number }
  }
  return (
    record.name === 'NoSuchKey' ||
    record.name === 'NotFound' ||
    record.Code === 'NoSuchKey' ||
    record.Code === 'NotFound' ||
    record.$metadata?.httpStatusCode === 404
  )
}

async function enqueueImageEmbeddingsBatch(): Promise<void> {
  try {
    await enqueueCreateImageEmbeddingsBatch()
  } catch (err) {
    onError(err instanceof Error ? err : new Error(String(err)))
  }
}
