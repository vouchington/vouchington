import { write, type QueryExecutor } from '@data-stores/psql'
import onError from '@modules/on-error'
import { deleteImageById } from '@services/images/delete'
import { getImageByIdFromPrimary } from '@services/images/get'
import sql from 'sql-template-strings'
import { recordImageAutoRemoval } from './image-auto-removal-audit.mts'
import { loadHashQuarantineState } from './image-moderation-queries.mts'
import { quarantineFlaggedPage, reconcileDeletedPendingQuarantine } from './quarantine-page.mts'
import { publishTerminalImageState } from './terminal-image-state.mts'
import { getOpenaiModerationWorkLimit } from './work-limits.mts'

type ModerationResults = Array<{ categories?: Record<string, boolean> }> | null | undefined

export type FlaggedImageHashRow = {
  id: string
  s3_key: string
  quarantine_pending_at: Date | null
  quarantined_at: Date | null
  openai_omni_moderation_results: unknown
  is_flagged_by_openai_omni_moderation: boolean | null
}

export async function listFlaggedImageHashPage({
  sha256,
  afterId,
  limit = getOpenaiModerationWorkLimit('flagged_image_hash_batch_size'),
  query = write,
}: {
  sha256: Buffer
  afterId?: string
  limit?: number
  query?: QueryExecutor
}): Promise<FlaggedImageHashRow[]> {
  const statement = sql`/* listFlaggedImageHashPage */
    SELECT id, s3_key, quarantine_pending_at, quarantined_at,
      openai_omni_moderation_results, is_flagged_by_openai_omni_moderation
    FROM images
    WHERE sha_256 = ${sha256}
      AND deleted_at IS NULL`
  if (afterId) statement.append(sql` AND id > ${afterId}::uuid`)
  statement.append(sql` ORDER BY id LIMIT ${limit + 1}`)
  const { rows } = await query<FlaggedImageHashRow>(statement)
  return rows
}

export async function deleteFlaggedImage(
  imageId: string,
  options?: {
    enqueueContinuation?: (data: { sha256Hex: string; afterId: string }) => Promise<unknown>
  },
): Promise<boolean> {
  const image = await getImageByIdFromPrimary(imageId, true, { includeQuarantinePending: true })
  if (!image) return false
  if (!image.sha_256) {
    throw new Error(`Flagged image ${imageId} is missing sha_256`)
  }
  if (image.deleted_at !== null && image.quarantine_pending_at !== null && !image.quarantined_at) {
    const settled = await reconcileDeletedPendingQuarantine(image)
    if (!settled) return false
  }
  return processFlaggedImageHashPage({
    sha256Hex: image.sha_256.toString('hex'),
    results: image.openai_omni_moderation_results,
    ...(options?.enqueueContinuation ? { enqueueContinuation: options.enqueueContinuation } : {}),
  })
}

export async function processFlaggedImageHashPage(input: {
  sha256Hex: string
  afterId?: string
  results?: unknown
  enqueueContinuation?: (data: { sha256Hex: string; afterId: string }) => Promise<unknown>
}): Promise<boolean> {
  const sha256 = Buffer.from(input.sha256Hex, 'hex')
  const limit = getOpenaiModerationWorkLimit('flagged_image_hash_batch_size')
  const results = (input.results ?? (await loadFlaggedResultsForHash(sha256))) as ModerationResults
  const quarantineState = await loadHashQuarantineState(sha256)
  const isSexualMinors = quarantineState.needsQuarantine || hasSexualMinorsFlag(results)
  const candidates = await listFlaggedImageHashPage({
    sha256,
    ...(input.afterId ? { afterId: input.afterId } : {}),
    limit,
  })
  const page = candidates.slice(0, limit)
  if (page.length === 0) {
    await markFlaggedHashDeletionCompleted(sha256)
    return true
  }

  const hasMore = candidates.length > limit
  const ids = page.map(row => row.id)
  if (results) {
    await write(sql`/* processFlaggedImageHashPage:propagate */
      UPDATE images
      SET openai_omni_moderation_results = ${JSON.stringify(results)}::jsonb,
          is_flagged_by_openai_omni_moderation = TRUE,
          openai_omni_moderation_created_at = COALESCE(openai_omni_moderation_created_at, NOW())
      WHERE id = ANY(${ids}::uuid[])
        AND deleted_at IS NULL
        AND is_flagged_by_openai_omni_moderation IS DISTINCT FROM TRUE
    `)
  }
  await Promise.all(ids.map(id => publishTerminalImageState(id, true)))

  if (isSexualMinors) {
    const quarantined = await quarantineFlaggedPage(page)
    if (!quarantined) return false
  }
  const deleteOptions = isSexualMinors
    ? ({ includeQuarantinePending: true, reportAdmissionFailure: true } as const)
    : undefined
  const auditReason = isSexualMinors ? 'openai_image_quarantine_csam' : undefined
  for (const row of page) {
    // oxlint-disable-next-line no-await-in-loop -- bounded page; keep post-reset deletion ordered by id
    await deleteImageById(row.id, deleteOptions)
    // oxlint-disable-next-line no-await-in-loop -- audit follows each completed deletion
    await recordAutoRemovalSafely(row.id, auditReason)
  }

  if (hasMore && input.enqueueContinuation) {
    await input.enqueueContinuation({
      sha256Hex: input.sha256Hex,
      afterId: page.at(-1)!.id,
    })
  } else if (!hasMore) {
    await markFlaggedHashDeletionCompleted(sha256)
  }
  return true
}

async function markFlaggedHashDeletionCompleted(sha256: Buffer): Promise<void> {
  await write(sql`/* markFlaggedHashDeletionCompleted */
    UPDATE images
    SET flagged_hash_deletion_completed_at = CURRENT_TIMESTAMP
    WHERE sha_256 = ${sha256}
      AND is_flagged_by_openai_omni_moderation IS TRUE
      AND flagged_hash_deletion_completed_at IS NULL
  `)
}

export async function processPendingFlaggedHashDeletionPage(
  rows: readonly { id: string; sha_256: Buffer }[],
  options?: {
    enqueueContinuation?: (data: { sha256Hex: string; afterId: string }) => Promise<unknown>
  },
): Promise<{ reconciled: number }> {
  const seen = new Set<string>()
  let reconciled = 0
  for (const row of rows) {
    const hex = row.sha_256.toString('hex')
    if (seen.has(hex)) continue
    seen.add(hex)
    // oxlint-disable-next-line no-await-in-loop -- bounded page; reconcile one unfinished hash at a time
    if (await deleteFlaggedImage(row.id, options)) reconciled++
  }
  return { reconciled }
}

export async function processPendingImageQuarantinePage(
  rows: readonly { id: string }[],
  options?: {
    enqueueContinuation?: (data: { sha256Hex: string; afterId: string }) => Promise<unknown>
  },
): Promise<{ reconciled: number }> {
  let reconciled = 0
  for (const { id } of rows) {
    // oxlint-disable-next-line no-await-in-loop -- bounded retries avoid concurrent duplicate quarantine transfers for the same source image
    if (await deleteFlaggedImage(id, options)) reconciled++
  }
  return { reconciled }
}

async function loadFlaggedResultsForHash(sha256: Buffer): Promise<unknown> {
  const { rows } = await write<{ openai_omni_moderation_results: unknown }>(sql`
    /* loadFlaggedResultsForHash */
    SELECT openai_omni_moderation_results FROM images
    WHERE sha_256 = ${sha256}
      AND is_flagged_by_openai_omni_moderation IS TRUE
      AND openai_omni_moderation_results IS NOT NULL
    ORDER BY openai_omni_moderation_created_at DESC NULLS LAST
    LIMIT 1
  `)
  return rows[0]?.openai_omni_moderation_results ?? null
}

function hasSexualMinorsFlag(results: ModerationResults): boolean {
  return results?.some(r => r.categories?.['sexual/minors'] === true) ?? false
}

async function recordAutoRemovalSafely(
  imageId: string,
  reason?: 'openai_image_quarantine_csam',
): Promise<void> {
  try {
    await recordImageAutoRemoval(imageId, reason ? { reason } : undefined)
  } catch (err) {
    /* c8 ignore next -- defensive audit failure isolation after deletion */
    onError(err as Error)
  }
}
