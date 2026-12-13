import { beginTransaction, withTransactionOptions, type TransactionQuery } from '@data-stores/psql'
import { observeSharedDbScope } from '@data-stores/psql/shared-db-scope-observer'
import { sharedDbIdsScope } from '@vouchington/postgres/query-telemetry'

export type RetainedMediaBindingCleanupPage = {
  scanned: number
  deleted: number
  hasMore: boolean
}

/** A separate bounded transaction; marker acknowledgement never holds cleanup locks.
 * `cursorPlacementIds` pages the singleton cursor across those ids. Production omits it.
 */
export async function cleanupRetainedMediaBindings(
  pageSize = 1_000,
  placementIds?: readonly string[],
  cursorPlacementIds?: readonly string[],
  borrowedQuery?: TransactionQuery,
): Promise<RetainedMediaBindingCleanupPage> {
  if (!Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 1_000) {
    throw new RangeError('Retained media binding cleanup page size must be between 1 and 1000')
  }
  if (placementIds && cursorPlacementIds) {
    throw new RangeError('Retained media cleanup accepts ids or a cursor page, not both')
  }
  const listedIds = cursorPlacementIds ?? placementIds
  if (placementIds && placementIds.length > pageSize) {
    throw new RangeError('Scoped retained media cleanup must fit one page')
  }
  if (listedIds?.length === 0) return { scanned: 0, deleted: 0, hasMore: false }
  observeSharedDbScope('cleanupRetainedMediaBindings', sharedDbIdsScope(listedIds))
  if (borrowedQuery)
    return withTransactionOptions({ query: borrowedQuery }, query =>
      cleanupRetainedMediaBindingsPage(query, pageSize, placementIds, cursorPlacementIds),
    )
  await using query = await beginTransaction()
  const result = await cleanupRetainedMediaBindingsPage(
    query,
    pageSize,
    placementIds,
    cursorPlacementIds,
  )
  await query.commit()
  return result
}

async function cleanupRetainedMediaBindingsPage(
  query: TransactionQuery,
  pageSize: number,
  placementIds?: readonly string[],
  cursorPlacementIds?: readonly string[],
): Promise<RetainedMediaBindingCleanupPage> {
  const listedIds = cursorPlacementIds ?? placementIds
  const trackCursor = placementIds === undefined
  if (trackCursor)
    await query(
      `/* ensureRetainedMediaBindingCleanupCursor */
        INSERT INTO retained_image_placement_binding_cleanup_cursors (is_singleton)
        VALUES (TRUE) ON CONFLICT DO NOTHING`,
    )
  const progress = trackCursor
    ? (
        await query<{ cursor_placement_id: string | null }>(
          `/* readRetainedMediaBindingCleanupProgress */
           SELECT cursor_placement_id FROM retained_image_placement_binding_cleanup_cursors
           WHERE is_singleton`,
        )
      ).rows[0]
    : null
  const lowerBound = progress?.cursor_placement_id ?? '00000000-0000-0000-0000-000000000000'
  const candidateValues: unknown[] = [lowerBound]
  const scopedIds =
    listedIds === undefined
      ? ''
      : `AND placement_id = ANY($${candidateValues.push(listedIds)}::uuid[])`
  const limitParam = `$${candidateValues.push(pageSize + 1)}`
  const { rows: candidates } = await query<{ placement_id: string; image_id: string }>(
    `/* listRetainedMediaBindingCleanupCandidates */
     SELECT placement_id, image_id FROM retained_image_placement_bindings
     WHERE placement_id > $1::uuid ${scopedIds}
     ORDER BY placement_id LIMIT ${limitParam}`,
    candidateValues,
  )
  const page = candidates.slice(0, pageSize)
  const pagePlacementIds = page.map(row => row.placement_id)
  const { rows: images } = await query<{ id: string }>(
    `/* lockRetainedMediaBindingImages */
     -- lock-reason: prevents: losing placement provenance between root and binding admission; writer: image placement creation.
     SELECT root.id FROM retained_image_identities root
     WHERE root.id = ANY($2::uuid[])
       AND EXISTS (SELECT 1 FROM retained_image_placement_bindings binding
         WHERE binding.image_id = root.id AND binding.placement_id = ANY($1::uuid[]))
     ORDER BY root.id FOR UPDATE OF root SKIP LOCKED`,
    [pagePlacementIds, page.map(row => row.image_id)],
  )
  const { rows: locked } = await query<{ placement_id: string }>(
    `/* lockRetainedMediaBindings */
     -- lock-reason: prevents: losing a pinned placement before its reference commits; writer: copyright target admission.
     SELECT placement_id FROM retained_image_placement_bindings
     WHERE placement_id = ANY($1::uuid[]) AND image_id = ANY($2::uuid[])
     ORDER BY placement_id FOR UPDATE SKIP LOCKED`,
    [pagePlacementIds, images.map(row => row.id)],
  )
  const { rowCount } = await query(
    `/* deleteUnreferencedRetainedMediaBindings */
     DELETE FROM retained_image_placement_bindings binding
     WHERE placement_id = ANY($1::uuid[])
       AND NOT EXISTS (SELECT 1 FROM media_placements live WHERE live.id = binding.placement_id)
       AND NOT EXISTS (SELECT 1 FROM media_delivery_registry_records registry
         WHERE registry.placement_id = binding.placement_id)
       AND NOT EXISTS (SELECT 1 FROM copyright_notice_targets target
         WHERE target.placement_id = binding.placement_id)
       AND NOT EXISTS (SELECT 1 FROM copyright_notice_target_images target_image
         WHERE target_image.placement_id = binding.placement_id)
       `,
    [locked.map(row => row.placement_id)],
  )
  const hasMore = candidates.length > pageSize
  if (trackCursor)
    await query(
      `/* checkpointRetainedMediaBindingCleanup */
       UPDATE retained_image_placement_binding_cleanup_cursors
       SET cursor_placement_id = $1
       WHERE is_singleton`,
      [hasMore ? page.at(-1)!.placement_id : null],
    )
  return { scanned: page.length, deleted: rowCount ?? 0, hasMore }
}
