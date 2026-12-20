import type { QueryExecutor } from '@data-stores/psql/types'
import sql from 'sql-template-strings'
import {
  imageDeliveryAuthorityStartedSql,
  markImageDeliveryAuthorityStarted,
} from './asset-admission-lock.mts'
import { assertImageDeliveryTransaction } from './transaction-contract.mts'

/**
 * Serializes mutations and edge publications that depend on a placement's delivery authority by
 * locking the affected `media_placements` rows in ascending `placement.id` order.
 *
 * Callers take this lock before reading placement availability or publishing an edge transition so
 * concurrent placement retirements, copyright withholdings, and edge publications share one
 * deadlock-free row-lock order without advisory locks or cross-placement image/post expansion.
 */
export async function lockImageDeliveryMutation(
  query: QueryExecutor,
  input: {
    postIds?: string[]
    imageIds?: string[]
    placementIds?: string[]
  },
): Promise<void> {
  assertImageDeliveryTransaction(query)
  const requestedPostIds = [...new Set(input.postIds ?? [])]
  const requestedImageIds = [...new Set(input.imageIds ?? [])]
  const requestedPlacementIds = [...new Set(input.placementIds ?? [])]
  if (
    requestedPostIds.length === 0 &&
    requestedImageIds.length === 0 &&
    requestedPlacementIds.length === 0
  ) {
    await markImageDeliveryAuthorityStarted(query)
    return
  }
  // Constrain the parent PK explicitly: a bare join still scanned every parent in measured plans.
  const lockPlacements = sql`/* lockImageDeliveryMutation:lockPlacements */
    WITH bindings AS MATERIALIZED (`
  lockPlacements.append(bindingProbes(requestedPostIds, requestedImageIds, requestedPlacementIds))
  lockPlacements.append(sql`)
    SELECT placement.id, `)
  lockPlacements.append(imageDeliveryAuthorityStartedSql())
  lockPlacements.append(sql` AS authority_started
    FROM bindings binding
    JOIN media_placements placement ON placement.id = binding.placement_id
      AND placement.id = ANY(ARRAY(SELECT placement_id FROM bindings))
    ORDER BY placement.id
    FOR UPDATE OF placement
  `)
  // lock-reason: prevents: publishing stale image access after a denial; writer: publishCommittedDeliveryRecord vs prepublishImagePlacementDenials
  // no-mistakes-disable-next-line postgres-bounded-statements -- Indexed post, image and placement probes expand only the requested identities and row locks follow placement ID order. A cap could leave a delivery-authority row unlocked during publication.
  const { rows } = await query<{ id: string }>(lockPlacements)
  if (rows.length === 0) await markImageDeliveryAuthorityStarted(query)
}

/** Every arm starts at its own indexed binding key; UNION removes overlapping input matches. */
function bindingProbes(
  postIds: string[],
  imageIds: string[],
  placementIds: string[],
): ReturnType<typeof sql> {
  return sql`
    SELECT placement_id FROM image_placements
    WHERE post_id = ANY(${postIds}::uuid[])
    UNION
    SELECT placement_id FROM image_placements
    WHERE image_id = ANY(${imageIds}::uuid[])
    UNION
    SELECT placement_id FROM image_placements
    WHERE placement_id = ANY(${placementIds}::uuid[])
    UNION
    SELECT placement_id FROM image_surface_placements
    WHERE image_id = ANY(${imageIds}::uuid[])
    UNION
    SELECT placement_id FROM image_surface_placements
    WHERE placement_id = ANY(${placementIds}::uuid[])
  `
}
