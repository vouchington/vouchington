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
  const statement = sql`/* listVouchedLinks */
    WITH pages AS (
      SELECT COALESCE(u.canonical_url_id, u.id) AS id, MAX(v.created_at) AS created_at,
        (array_agg(candidate.id ORDER BY candidate.id))[1] AS note_id,
        (EXTRACT(EPOCH FROM MAX(v.created_at)) * 1000000)::bigint AS activity
      FROM relation__user__vouch__url v
      JOIN urls u ON u.id = v.object_id
      LEFT JOIN url_vouch_notes candidate ON candidate.user_id=v.subject_id AND candidate.url_id=v.object_id
      WHERE v.subject_id = ${userId} AND v.deleted_at IS NULL
      GROUP BY COALESCE(u.canonical_url_id, u.id)
    )
    SELECT n.note, n.id AS note_id, pages.id, pages.created_at, pages.activity::text AS activity, urls.url,
      url_hostnames.hostname, c.title, LEFT(`
    .append(crawlDescriptionSql())
    .append(sql`, 500) AS description
    FROM pages
    LEFT JOIN url_vouch_notes n ON n.id = pages.note_id
    JOIN urls ON urls.id = pages.id
    JOIN url_hostnames ON url_hostnames.id = urls.hostname_id
    LEFT JOIN LATERAL (
      SELECT title, meta_tags, embed_metadata FROM crawls
      WHERE url_id = pages.id AND id >= fn_min_child_uuidv7(pages.id)
        AND response_status_code = 200 AND network_error IS NULL
      ORDER BY id DESC LIMIT 1
    ) c ON true
    WHERE NOT url_hostnames.is_blocked`)
    .append(siteFilterSql(site && reverseHostnameLabels(site)))
  if (text) {
    const pattern = toLikeQuery(text)
    statement.append(sql` AND (urls.url ILIKE ${pattern} OR c.title ILIKE ${pattern})`)
  }
  if (cursor)
    statement
      .append(sql` AND (pages.activity, pages.id) `)
      .append(oldest ? sql`>` : sql`<`)
      .append(sql` (${cursor.activity}::bigint, ${cursor.id}::uuid)`)
  statement
    .append(
      oldest
        ? sql` ORDER BY pages.activity, pages.id`
        : sql` ORDER BY pages.activity DESC, pages.id DESC`,
    )
    .append(sql` LIMIT ${limit + 1}`)
  // Opening this list immediately after adding or removing a vouch must reflect that write.
  const { rows } = await write<Row>(statement)
  const { window, hasMore } = sliceRawKeysetPage(rows, limit)
  const cursorFor = ({ activity, id }: Row) =>
    encodeCommunityLinksCursor({ count: 0, activity, id }, scope)
  return {
    results: window.map(({ activity: _activity, ...row }) => row),
    page_info: {
      has_next_page: hasMore,
      start_cursor: window[0] ? cursorFor(window[0]) : null,
      end_cursor: hasMore ? cursorFor(window.at(-1)!) : null,
    },
  }
}
