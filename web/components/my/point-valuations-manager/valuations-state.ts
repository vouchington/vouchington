import type { ListResponse } from '@/types/api-responses'
import type { PointValuation } from '@/types/my'

export function mergePointValuationPages(
  pages: Array<ListResponse<PointValuation>>,
  upserts: Map<string, PointValuation>,
  deletedIds: Set<string>,
): PointValuation[] {
  const valuations = new Map<string, PointValuation>()
  for (const page of pages) {
    for (const valuation of page.results) valuations.set(valuation.id, valuation)
  }
  for (const [id, valuation] of upserts) valuations.set(id, valuation)
  for (const id of deletedIds) valuations.delete(id)
  return [...valuations.values()].toSorted((left, right) => left.id.localeCompare(right.id))
}
