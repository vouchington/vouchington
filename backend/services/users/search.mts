import { read } from '@data-stores/psql'
import {
  buildPageInfo,
  decodeUuidCursor,
  hasExactKeys,
  parseBoundedIntegerLimit,
} from '@modules/pagination'
import type { PageInfo } from '@voucha/types/pagination'
import { isEmailAddress } from '@ts-shared/utils/validation-core'
import { isUUID } from '@modules/utils'
import type { PrivateUser, PublicUser } from './types.mts'

const DEFAULT_LIMIT = 10
const MAX_LIMIT = 25

/**
 * `discoverableTo` leaves out suspended accounts and people that viewer blocked or muted, for a
 * surface that suggests people rather than looking one up.
 */
export async function searchUsers(
  q: string,
  options: { limit?: number; after?: string; discoverableTo?: string } = {},
): Promise<{ results: PublicUser[]; page_info: PageInfo }> {
  const scope = usersSearchCursorScope({ query: q, admin: false })
  const after = options.after
    ? decodeUuidCursor(
        options.after,
        (cursor): cursor is { name: string; id: string; scope: string } =>
          hasExactKeys(cursor, ['name', 'id', 'scope']) &&
          cursor.scope === scope &&
          typeof cursor.id === 'string' &&
          typeof cursor.name === 'string' &&
          !cursor.name.includes('\0'),
        'Invalid cursor format',
      )
    : undefined
  const prefix = q.trim().toLowerCase()
  if (!prefix) {
    return {
      results: [],
      page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
    }
  }

  const limit = parseBoundedIntegerLimit(options.limit, {
    min: 1,
    max: MAX_LIMIT,
    default: DEFAULT_LIMIT,
  })
  const values: Array<string | number> = [prefix]
  const upperPrefix = nextUsernamePrefix(prefix)
  const upperFilter =
    upperPrefix === undefined
      ? ''
      : ` AND LOWER(users.username) COLLATE "C" < $${values.push(upperPrefix)}`
  const afterFilter = after
    ? ` AND (LOWER(users.username) COLLATE "C", users.id) > ($${values.push(after.name)}, $${values.push(after.id)})`
    : ''
  const viewer = options.discoverableTo && `$${values.push(options.discoverableTo)}`
  const discoverableFilter = viewer
    ? `
      AND NOT EXISTS (
        SELECT 1 FROM user_suspensions
        WHERE user_suspensions.user_id = users.id AND user_suspensions.lifted_at IS NULL
      )
      AND NOT EXISTS (
        SELECT 1 FROM relation__user__block__user AS blocks
        WHERE blocks.subject_id = ${viewer} AND blocks.object_id = users.id
          AND blocks.deleted_at IS NULL
      )
      AND NOT EXISTS (
        SELECT 1 FROM relation__user__mute__user AS mutes
        WHERE mutes.subject_id = ${viewer} AND mutes.object_id = users.id
          AND mutes.deleted_at IS NULL
      )`
    : ''

  const { rows } = await read<{ id: string; username_sort: string; profile: PublicUser }>(
    `/* searchUsers */
    SELECT users.id, LOWER(users.username) COLLATE "C" AS username_sort,
      (SELECT to_jsonb(profile) FROM view_users_public profile WHERE profile.id = users.id) AS profile
    FROM users
    WHERE users.deleted_at IS NULL
      AND users.username IS NOT NULL
      AND LOWER(users.username) COLLATE "C" >= $1${upperFilter}${afterFilter}${discoverableFilter}
    ORDER BY username_sort, users.id
    LIMIT $${values.push(limit + 1)}`,
    values,
  )

  const page = rows.slice(0, limit)
  return {
    results: page.map(row => row.profile),
    page_info: buildPageInfo(page, {
      hasNextPage: rows.length > limit,
      getCursor: row => ({ name: row.username_sort, id: row.id, scope }),
    }),
  }
}

export async function searchAdminUsers(
  q: string,
  options: { limit?: number; after?: string } = {},
): Promise<{ results: PrivateUser[]; hasNextPage: boolean }> {
  const query = q.trim()
  if (!query) return { results: [], hasNextPage: false }

  const limit = Math.max(0, Math.min(options.limit ?? DEFAULT_LIMIT, MAX_LIMIT))
  const lowerQuery = query.toLowerCase()
  const escapedQuery = escapeLikePattern(lowerQuery)
  const filters = [`LOWER(users.username) LIKE $1 ESCAPE '\\'`]
  const values: Array<string | number> = [`${escapedQuery}%`]

  if (isUUID(query)) {
    filters.push(`users.id = $${values.push(query)}`)
  }

  if (isEmailAddress(query)) {
    filters.push(`EXISTS (
      SELECT 1
      FROM user_email_addresses
      WHERE user_email_addresses.email_address = $${values.push(lowerQuery)}
        AND user_email_addresses.user_id = users.id
        AND user_email_addresses.is_primary = TRUE
    )`)
  }

  const matchFilter = filters.map(filter => `(${filter})`).join(' OR ')
  const afterFilter =
    options.after !== undefined
      ? ` AND COALESCE(LOWER(users.username), '') > $${values.push(options.after)}`
      : ''

  const { rows } = await read(
    `/* searchAdminUsers */
    WITH matched_users AS MATERIALIZED (
      SELECT
        users.id,
        COALESCE(LOWER(users.username), '') AS username_sort
      FROM users
      WHERE users.deleted_at IS NULL
        AND (${matchFilter})${afterFilter}
      -- No secondary tiebreaker needed: username_sort ties only at '' (no username), and the id/
      -- email branches are each globally unique and mutually exclusive per query, so at most one
      -- username-less row can ever appear in a single result set.
      ORDER BY username_sort
      LIMIT $${values.push(limit + 1)}
    )
    SELECT vup.*
    FROM matched_users
    JOIN LATERAL (
      SELECT * FROM view_users_private WHERE id = matched_users.id LIMIT 1
    ) vup ON true
    ORDER BY matched_users.username_sort`,
    values,
  )

  const hasNextPage = rows.length > limit
  return { results: rows.slice(0, limit) as PrivateUser[], hasNextPage }
}

/**
 * Cursor scope for `GET /api/v1/users?q=`. Admin and public callers see different result sets for
 * the same query (UUID/email exact-match branches are admin-only), so scope must bind the view.
 */
export function usersSearchCursorScope(filters: { query: string; admin: boolean }): string {
  return JSON.stringify({
    query: filters.query.trim().toLowerCase(),
    admin: filters.admin,
    order: 'username-asc',
  })
}

function escapeLikePattern(pattern: string): string {
  return pattern.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_')
}

/** Exclusive upper bound of a prefix in the "C" collation. */
function nextUsernamePrefix(prefix: string): string | undefined {
  const characters = Array.from(prefix)
  for (let index = characters.length - 1; index >= 0; index--) {
    const codePoint = characters[index]!.codePointAt(0)!
    if (codePoint === 0x10ffff) continue
    const next = codePoint === 0xd7ff ? 0xe000 : codePoint + 1
    return characters.slice(0, index).join('') + String.fromCodePoint(next)
  }
  return undefined
}
