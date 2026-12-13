import type { EntityRelationMetadata } from './metadata.mts'

// Both the joined page and the outer UNION ALL expose these output column names.
const newestOrder = 'created_at DESC, object_id DESC'
export const bestRelationOrder = `votes_score_sort DESC, ${newestOrder}`

export function buildRelationOrder(
  metadata: EntityRelationMetadata,
  sort: 'best' | 'newest',
): string {
  // Non-election relations have no score, so best falls back to newest.
  return sort === 'best' && metadata.election ? bestRelationOrder : newestOrder
}
