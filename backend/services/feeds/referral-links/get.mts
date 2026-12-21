import {
  createAsyncGeneratorFromCursor,
  resolveCursorOptionsFromQueryOptions,
  type QueryOptions,
} from '@data-stores/psql'
import type { PrivateUser } from '@services/users/types'
import { decodeUuidCursor, encodeCursor, isSimpleCursor } from '@modules/pagination'
import type { PageInfo } from '@voucha/types/pagination'
import { buildReferralLinksFeedQuery } from './query.mts'
import { clampLimit } from '@services/pagination'
import type {
  ReferralLinkFeedRow,
  ReferralLinkFeedUserRow,
  ReferralLinksFeedType,
} from './types.mts'

export async function getReferralLinksFeed(
  currentUser: PrivateUser,
  feedType: ReferralLinksFeedType,
  options: QueryOptions & { limit?: number; after?: string } = {},
): Promise<{
  results: ReferralLinkFeedRow[]
  users: Record<string, ReferralLinkFeedUserRow>
  page_info: PageInfo
}> {
  const limit = clampLimit(options.limit)

  let cursorId: string | undefined
  if (options.after) {
    const cursor = decodeUuidCursor(options.after, isSimpleCursor, 'Invalid cursor format')
    cursorId = cursor.id
  }

  const query = buildReferralLinksFeedQuery(currentUser.id, feedType, limit + 1, cursorId)
  type MatchedRow = ReferralLinkFeedRow & Omit<ReferralLinkFeedUserRow, 'id'>
  const rows: MatchedRow[] = []
  for await (const row of createAsyncGeneratorFromCursor<MatchedRow>(
    `/* getReferralLinksFeed */ ${query.text}`,
    query.values,
    resolveCursorOptionsFromQueryOptions(options, limit + 1),
  )) {
    rows.push(row)
  }
  const hasNextPage = rows.length > limit
  if (hasNextPage) rows.pop()

  const results: ReferralLinkFeedRow[] = rows.map(row => ({
    id: row.id,
    user_id: row.user_id,
    referral_program_id: row.referral_program_id,
    referral_program_name: row.referral_program_name,
    referral_program_slug: row.referral_program_slug,
    url: row.url,
    label: row.label,
  }))

  const users: Record<string, ReferralLinkFeedUserRow> = {}
  for (const row of rows) {
    if (!users[row.user_id]) {
      users[row.user_id] = {
        id: row.user_id,
        username: row.username,
        account_type: row.account_type,
        display_name: row.display_name,
        profile_image_id: row.profile_image_id,
      }
    }
  }

  return {
    results,
    users,
    page_info: {
      has_next_page: hasNextPage,
      end_cursor: hasNextPage ? encodeCursor({ id: rows[limit - 1]!.id }) : null,
      start_cursor: results.length > 0 ? encodeCursor({ id: results[0]!.id }) : null,
    },
  }
}
