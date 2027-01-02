import { write } from '@data-stores/psql'
import { crawlDescriptionSql } from '@modules/feed-query-builders/crawl-description'
import { clampLimit } from '@services/pagination'
import { sliceRawKeysetPage } from '@vouchington/pagination'
import sql from 'sql-template-strings'
import {
  decodeCommunityLinksCursor,
  encodeCommunityLinksCursor,
  getCommunityLinksCursorScope,
} from './cursor.mts'
import { toLikeQuery } from './search.mts'
import { siteFilterSql } from './site-filter.mts'
import { parseWebSearchQuery, reverseHostnameLabels } from './site-operator.mts'
import type { WebSearchOptions } from './types.mts'

type Row = {
  note: string | null
  note_id: string | null
  id: string
  address_id: string
  url: string
  hostname: string
  title: string | null
  description: string | null
  created_at: Date
  activity: string
}

export async function listVouchedLinks(
  userId: string,
  options: Omit<WebSearchOptions, 'sort'> & { sort: 'newest' | 'oldest' },
) {
  const { text, site } = parseWebSearchQuery(options.query)
  const scope = getCommunityLinksCursorScope(`vouches:${userId}:${options.sort}`, options.query)
  const cursor =
    options.after === undefined ? null : decodeCommunityLinksCursor(options.after, scope)
  const limit = Math.trunc(clampLimit(options.limit, 100))
  const oldest = options.sort === 'oldest'
  // Each page is listed at its newest vouch. Reading vouches in order and skipping the older ones of
  // a page stops at the limit, however many vouches the member has.
  const statement = sql`/* listVouchedLinks */
    SELECT n.note, n.id AS note_id, page.id, v.created_at, v.object_id AS address_id,
      (EXTRACT(EPOCH FROM v.created_at) * 1000000)::bigint::text AS activity, page.url,
      url_hostnames.hostname, c.title, LEFT(`
    .append(crawlDescriptionSql())
    .append(sql`, 500) AS description
    FROM relation__user__vouch__url v
    JOIN urls address ON address.id = v.object_id
    JOIN urls page ON page.id = COALESCE(address.canonical_url_id, address.id)
    JOIN url_hostnames ON url_hostnames.id = page.hostname_id
    LEFT JOIN LATERAL (
      SELECT note.id, note.note
      FROM urls other
      JOIN url_vouch_notes note ON note.url_id = other.id AND note.user_id = ${userId}
      WHERE other.id = page.id OR other.canonical_url_id = page.id
      ORDER BY note.id LIMIT 1
    ) n ON true
    LEFT JOIN LATERAL (
      SELECT title, meta_tags, embed_metadata FROM crawls
      WHERE url_id = page.id AND id >= fn_min_child_uuidv7(page.id)
        AND response_status_code = 200 AND network_error IS NULL
      ORDER BY id DESC LIMIT 1
    ) c ON true
    WHERE v.subject_id = ${userId} AND v.deleted_at IS NULL AND NOT url_hostnames.is_blocked
      AND NOT EXISTS (
        SELECT 1 FROM urls other
        JOIN relation__user__vouch__url newer ON newer.object_id = other.id
        WHERE (other.id = page.id OR other.canonical_url_id = page.id)
          AND newer.subject_id = ${userId} AND newer.deleted_at IS NULL
          AND (newer.created_at, newer.object_id) > (v.created_at, v.object_id)
      )`)
    .append(siteFilterSql(site && reverseHostnameLabels(site)))
  if (text) {
    const pattern = toLikeQuery(text)
    statement.append(sql` AND (page.url ILIKE ${pattern} OR c.title ILIKE ${pattern})`)
  }
  if (cursor)
    statement
      .append(sql` AND (v.created_at, v.object_id) `)
      .append(oldest ? sql`>` : sql`<`)
      .append(
        sql` (to_timestamp(0) + ${cursor.activity}::bigint * INTERVAL '1 microsecond', ${cursor.id}::uuid)`,
      )
  statement
    .append(
      oldest
        ? sql` ORDER BY v.created_at, v.object_id`
        : sql` ORDER BY v.created_at DESC, v.object_id DESC`,
    )
    .append(sql` LIMIT ${limit + 1}`)
  // Opening this list immediately after adding or removing a vouch must reflect that write.
  const { rows } = await write<Row>(statement)
  const { window, hasMore } = sliceRawKeysetPage(rows, limit)
  const cursorFor = ({ activity, address_id }: Row) =>
    encodeCommunityLinksCursor({ count: 0, activity, id: address_id }, scope)
  return {
    results: window.map(({ activity: _activity, address_id: _addressId, ...row }) => row),
    page_info: {
      has_next_page: hasMore,
      start_cursor: window[0] ? cursorFor(window[0]) : null,
      end_cursor: hasMore ? cursorFor(window.at(-1)!) : null,
    },
  }
}
