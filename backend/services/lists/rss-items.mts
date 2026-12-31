import { getPaginationLimits } from '@services/pagination'
import { searchListItems } from './items.mts'
import { getListRssEntryLimit } from './rss-config.mts'

// Keep the public list query and its visibility checks intact. At most one
// cursor continuation keeps a lowered pagination limit from multiplying work.
export async function getListRssItems(listId: string) {
  const { max } = getPaginationLimits()
  const limit = getListRssEntryLimit()
  const first = await searchListItems(listId, {
    limit: Math.min(max, limit),
    includeRootPostType: true,
  })
  const remaining = limit - first.results.length
  const { has_next_page, end_cursor } = first.page_info
  if (!has_next_page || !end_cursor || remaining <= 0) return first.results
  const next = await searchListItems(listId, {
    limit: Math.min(max, remaining),
    after: end_cursor,
    includeRootPostType: true,
  })
  return [...first.results, ...next.results]
}
