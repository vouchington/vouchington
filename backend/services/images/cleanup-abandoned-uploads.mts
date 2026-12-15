import { getImagesWorkLimit } from './work-limits.mts'
import { beginTransaction } from '@data-stores/psql'
import sql from 'sql-template-strings'
import onError from '@modules/on-error'
import { markImageUploadSourcesDeleted } from './complete-upload-state.mts'
import { cleanupStagedUploadSources } from './cleanup-staged-upload-source.mts'
import { deleteKnownImageStorageFromS3 } from './s3-upload-lifecycle.mts'
import { enqueueBulkExtractImageMetadata } from '@queues/image-uploads/enqueues'
import type { AbandonedUploadSweep, UploadCleanupPhase } from '@queues/content-analysis/types'
import { readUploadCleanupPage, uploadCleanupPredicate } from './cleanup-upload-queries.mts'
import { UPLOAD_CLEANUP_PHASES, uploadCleanupCutoff } from './cleanup-upload-sweep.mts'

const ABANDONED_UPLOAD_ERROR = 'Upload abandoned before completion'

/** One bounded pass; the caller persists each completed phase before another phase starts. */
export async function cleanupAbandonedUploads(
  sweep: AbandonedUploadSweep,
  save: (sweep: AbandonedUploadSweep) => Promise<void>,
) {
  const batchSize = getImagesWorkLimit('cleanup_batch_size')
  let state = sweep
  const counts = { cleaned: 0, recovered: 0, stagedSourcesDeleted: 0 }
  if (!state.windows.staged.done) await runPhase('staged')
  if (!state.windows.recovery.done) await runPhase('recovery')
  if (!state.windows.abandonment.done) await runPhase('abandonment')
  return {
    ...counts,
    hasMore: UPLOAD_CLEANUP_PHASES.some(phase => !state.windows[phase].done),
  }

  async function runPhase(phase: UploadCleanupPhase) {
    const { page, abandoned } = await readPhase(state, phase, batchSize)
    const rows = page.slice(0, batchSize)
    if (phase === 'staged') {
      counts.stagedSourcesDeleted = await cleanupStagedUploadSources(rows.map(image => image.id))
    } else if (phase === 'recovery') {
      // A rejection prevents checkpointing. A deduplicated admission already has live extraction work.
      await enqueueBulkExtractImageMetadata(rows.map(image => image.id))
      counts.recovered += rows.length
    } else {
      const deletions = await Promise.allSettled(abandoned.map(deleteAbandonedStorage))
      rejectFailedPageEffects(deletions)
      const deletedIds = deletions.flatMap(result =>
        result.status === 'fulfilled' && result.value ? [result.value] : [],
      )
      await markImageUploadSourcesDeleted(deletedIds)
      counts.cleaned += abandoned.length
    }
    const last = rows.at(-1)
    state = {
      recoveryCutoff: state.recoveryCutoff,
      abandonmentCutoff: state.abandonmentCutoff,
      windows: {
        ...state.windows,
        [phase]: {
          ...state.windows[phase],
          ...(last ? { after: { id: last.id, stagedAt: last.staged_at } } : {}),
          done: page.length <= batchSize,
        },
      },
    }
    await save(state)
  }
}

async function readPhase(
  sweep: AbandonedUploadSweep,
  phase: UploadCleanupPhase,
  batchSize: number,
) {
  await using transaction = await beginTransaction()
  const cutoff = uploadCleanupCutoff(sweep, phase)
  const page = await readUploadCleanupPage(
    transaction,
    phase,
    cutoff,
    sweep.windows[phase],
    batchSize,
  )
  let abandoned: AbandonedUpload[] = []
  if (phase === 'abandonment' && page.length) {
    const ids = page.slice(0, batchSize).map(image => image.id)
    const statement = sql`/* cleanupAbandonedUploads:abandonment */
      UPDATE images SET deleted_at = CURRENT_TIMESTAMP,
        deletion_posts_completed_at = CURRENT_TIMESTAMP,
        upload_error = ${ABANDONED_UPLOAD_ERROR}
      WHERE id = ANY(${ids}::uuid[]) AND upload_staged_at < ${cutoff}::timestamptz
        AND `
    statement.append(uploadCleanupPredicate('abandonment')).append(sql`
      RETURNING images.id, images.s3_key, images.sha_256, images.upload_staged_at, images.upload_promoted_at`)
    const { rows } = await transaction<AbandonedUpload>(statement)
    abandoned = rows
  }
  await transaction.commit()
  return { page, abandoned }
}

type AbandonedUpload = {
  id: string
  s3_key: string
  sha_256: Buffer | null
  upload_staged_at: Date
  upload_promoted_at: Date | null
}

async function deleteAbandonedStorage(image: AbandonedUpload): Promise<string | undefined> {
  try {
    await deleteKnownImageStorageFromS3(image)
    return image.id
  } catch (err) {
    onError(err as Error)
    return undefined
  }
}

function rejectFailedPageEffects(results: readonly PromiseSettledResult<unknown>[]): void {
  const errors = results.flatMap((result): unknown[] => {
    if (result.status !== 'rejected') return []
    const reason: unknown = result.reason
    return [reason]
  })
  if (errors.length) throw new AggregateError(errors, 'Upload cleanup page effects failed')
}
