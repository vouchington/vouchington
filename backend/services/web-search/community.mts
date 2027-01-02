import { read, write } from '@data-stores/psql'
import { getMinUuidv7ForDate } from '@modules/utils'
import { clampLimit } from '@services/pagination'
import type { PageInfo } from '@voucha/types/pagination'
import type { BasicUser } from '@services/users/types'
import { sliceRawKeysetPage } from '@vouchington/pagination'
import { buildCommunityLinksQuery } from './community-query.mts'
import { getCommunityLinksWindowDays } from './config.mts'
import {
  decodeCommunityLinksCursor,
  encodeCommunityLinksCursor,
  getCommunityLinksCursorScope,
} from './cursor.mts'
import { toLikeQuery } from './search.mts'
import { parseWebSearchQuery, reverseHostnameLabels } from './site-operator.mts'
import type { LinkSignal, WebSearchOptions } from './types.mts'

const DAY_MS = 24 * 60 * 60 * 1000

export type CommunityLinkRow = {
  url_id: string
  activity: string
  count: number
  signals: { signal: LinkSignal; user_id: string | null }[]
}
export type CommunityLinkPage = { rows: CommunityLinkRow[]; page_info: PageInfo }

/** Link ids with the reason each is listed. `following` needs a signed-in viewer. */
export async function findCommunityLinks(
  currentUser: BasicUser | null,
  scope: 'community' | 'following',
  options: WebSearchOptions,
  random?: { previous: string | null },
): Promise<CommunityLinkPage> {
  const { text, site } = parseWebSearchQuery(options.query)
  const cursorScope = getCommunityLinksCursorScope(scope, options.query.trim(), options.sort)
  const cursor =
    options.after === undefined ? null : decodeCommunityLinksCursor(options.after, cursorScope)
  const limit = Math.trunc(clampLimit(options.limit, 100))
  const cutoff = new Date(Date.now() - getCommunityLinksWindowDays(scope) * DAY_MS)
  // A member who just vouched, blocked or followed someone must see that at once.
  const run = currentUser ? write : read
  const { rows } = await run<CommunityLinkRow>(
    buildCommunityLinksQuery(currentUser, {
      scope,
      random,
      mostVouched: options.sort === 'most_vouched',
      cursorCount: cursor?.count ?? null,
      text,
      likeQuery: toLikeQuery(text),
      reversedSite: site && reverseHostnameLabels(site),
      cutoff,
      cutoffId: getMinUuidv7ForDate(cutoff),
      fetchLimit: limit + 1,
      cursorActivity: cursor?.activity ?? null,
      cursorId: cursor?.id ?? null,
    }),
  )
  const { window, hasMore } = sliceRawKeysetPage(rows, limit)
  const cursorFor = (row: CommunityLinkRow) =>
    encodeCommunityLinksCursor(
      { count: row.count, activity: row.activity, id: row.url_id },
      cursorScope,
    )
  return {
    rows: window,
    page_info: {
      has_next_page: hasMore,
      start_cursor: window[0] ? cursorFor(window[0]) : null,
      end_cursor: hasMore && window.at(-1) ? cursorFor(window.at(-1)!) : null,
    },
  }
}
