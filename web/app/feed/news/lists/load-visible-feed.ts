import { projectListCards } from '@/lib/view-models/list-cards'
import type { ListsFeedResponseBody } from '@/types/api-responses'

export async function loadVisibleFeed(
  load: (after?: string) => Promise<ListsFeedResponseBody>,
  after: string | undefined,
  maxPages: number,
  inline: boolean,
) {
  let cursor = after
  let page = projectListCards(await load(cursor), inline)
  for (let count = 1; count < maxPages; count++) {
    const { has_next_page, end_cursor } = page.page_info
    // A post-only page is visible even though it has no news results.
    if (page.entries.length || !has_next_page || !end_cursor || end_cursor === cursor) break
    cursor = end_cursor
    // oxlint-disable-next-line no-await-in-loop -- Each cursor comes from the previous response.
    page = projectListCards(await load(cursor), inline)
  }
  return page
}
