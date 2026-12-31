import { readerEmptyPageLimit } from '@/lib/reader-empty-page-limit'

export async function loadVisibleFeed<
  T extends {
    results: unknown[]
    page_info: { has_next_page: boolean; end_cursor: string | null }
  },
>(load: (after?: string) => Promise<T>, after?: string) {
  let cursor = after
  let page = await load(cursor)
  const maxPages = readerEmptyPageLimit(process.env.READER_EMPTY_PAGE_LIMIT)
  for (let count = 1; count < maxPages; count++) {
    const { has_next_page, end_cursor } = page.page_info
    if (page.results.length || !has_next_page || !end_cursor || end_cursor === cursor) break
    cursor = end_cursor
    // oxlint-disable-next-line no-await-in-loop -- Each cursor comes from the previous response.
    page = await load(cursor)
  }
  return page
}
