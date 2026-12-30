import { getImagesWorkLimit } from './work-limits.mts'
import { beginTransaction } from '@data-stores/psql'
import sql from 'sql-template-strings'
import onError from '@modules/on-error'
import { markImageUploadSourcesDeleted } from './complete-upload-state.mts'
import { cleanupStagedUploadSources } from './cleanup-staged-upload-source.mts'
import { deleteImageUploadSourceFromS3 } from './s3-upload-lifecycle.mts'
import {
  deleteRetiredImageStorageObjectsFromS3,
  removeRetiredImageStorageObjectRows,
  retireAndDeleteSharedImageStorage,
} from './storage-objects.mts'
import { enqueueBulkExtractImageMetadata } from '@queues/image-uploads/enqueues'
import type { AbandonedUploadSweep, UploadCleanupPhase } from '@queues/content-analysis/types'
import {
  readRetiredImageStoragePage,
  readUploadCleanupPage,
  uploadCleanupPredicate,
  type RetiredImageStorageRow,
} from './cleanup-upload-queries.mts'
import { UPLOAD_CLEANUP_PHASES, uploadCleanupCutoff } from './cleanup-upload-sweep.mts'

const ABANDONED_UPLOAD_ERROR = 'Upload abandoned before completion'
const STORAGE_CLEANUP_CONCURRENCY = 4

/** One bounded pass; the caller persists each completed phase before another phase starts. */
export async function cleanupAbandonedUploads(
  sweep: AbandonedUploadSweep,
  save: (sweep: AbandonedUploadSweep) => Promise<void>,
) {
  const batchSize = getImagesWorkLimit('cleanup_batch_size')
  let state = sweep
  const counts = { cleaned: 0, recovered: 0, stagedSourcesDeleted: 0, retiredStorageDeleted: 0 }
  if (!state.windows.staged.done) await runPhase('staged')
  if (!state.windows.recovery.done) await runPhase('recovery')
  if (!state.windows.abandonment.done) await runPhase('abandonment')
  if (!state.windows.retiredStorage.done) await runPhase('retiredStorage')
  return {
    ...counts,
    hasMore: UPLOAD_CLEANUP_PHASES.some(phase => !state.windows[phase].done),
  }

  async function runPhase(phase: UploadCleanupPhase) {
    const { page, abandoned, retired } = await readPhase(state, phase, batchSize)
    const rows = page.slice(0, batchSize)
    if (phase === 'staged') {
      counts.stagedSourcesDeleted = await cleanupStagedUploadSources(rows.map(image => image.id))
    } else if (phase === 'recovery') {
      // A rejection prevents checkpointing. A deduplicated admission already has live extraction work.
      await enqueueBulkExtractImageMetadata(rows.map(image => image.id))
      counts.recovered += rows.length
    } else if (phase === 'retiredStorage') {
      const deletions = await settleInChunks(retired, deleteRetiredStorage)
      rejectFailedPageEffects(deletions)
      const deletedIds = deletions.flatMap(result =>
        result.status === 'fulfilled' && result.value ? [result.value] : [],
      )
      await removeRetiredImageStorageObjectRows(deletedIds)
      counts.retiredStorageDeleted += deletedIds.length
    } else {
      const deletions = await settleInChunks(abandoned, deleteAbandonedStorage)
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
  if (phase === 'retiredStorage') {
    const retiredPage = await readRetiredImageStoragePage(
      transaction,
      sweep.windows.retiredStorage,
      batchSize,
    )
    await transaction.commit()
    return {
      page: retiredPage,
      abandoned: [] as AbandonedUpload[],
      retired: retiredPage.slice(0, batchSize),
    }
  }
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
  return { page, abandoned, retired: [] as RetiredImageStorageRow[] }
}

type AbandonedUpload = {
  id: string
  s3_key: string
  sha_256: Buffer | null
  upload_staged_at: Date
  upload_promoted_at: Date | null
}

async function deleteAbandonedStorage(image: AbandonedUpload): Promise<string | undefined> {
  const tasks: Array<Promise<unknown>> = [deleteImageUploadSourceFromS3(image)]
  if (image.s3_key !== image.id || image.sha_256 !== null || image.upload_promoted_at !== null) {
    tasks.push(retireAndDeleteSharedImageStorage(image.s3_key))
  }
  const results = await Promise.allSettled(tasks)
  const failed = results.filter(
    (result): result is PromiseRejectedResult => result.status === 'rejected',
  )
  for (const result of failed) onError(result.reason as Error)
  return failed.length === 0 ? image.id : undefined
}

async function deleteRetiredStorage(row: RetiredImageStorageRow): Promise<string | undefined> {
  try {
    await deleteRetiredImageStorageObjectsFromS3(row.s3_key)
    return row.id
  } catch (err) {
    onError(err as Error)
    return undefined
  }
}

async function settleInChunks<Row>(
  rows: readonly Row[],
  cleanup: (row: Row) => Promise<string | undefined>,
): Promise<PromiseSettledResult<string | undefined>[]> {
  const results: PromiseSettledResult<string | undefined>[] = []
  for (let offset = 0; offset < rows.length; offset += STORAGE_CLEANUP_CONCURRENCY) {
    const chunk = rows.slice(offset, offset + STORAGE_CLEANUP_CONCURRENCY)
    // oxlint-disable-next-line no-await-in-loop -- cap concurrent retirement transactions and S3 deletions per sweep
    results.push(...(await Promise.allSettled(chunk.map(cleanup))))
  }
  return results
}

function rejectFailedPageEffects(results: readonly PromiseSettledResult<unknown>[]): void {
  const errors = results.flatMap((result): unknown[] => {
    if (result.status !== 'rejected') return []
    const reason: unknown = result.reason
    return [reason]
  })
  if (errors.length) throw new AggregateError(errors, 'Upload cleanup page effects failed')
}
