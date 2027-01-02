import { write } from '@data-stores/psql'
import { isUsername, isUUID } from '@modules/utils'
import sql from 'sql-template-strings'
import type { BasicUser, UserPrivacyAudience } from './types.mts'

export function visibleSharerQuery(currentUser: BasicUser | null, idOrSlug: string, likes = false) {
  const viewer = currentUser?.id ?? null
  const identifier = isUUID(idOrSlug)
    ? sql`owner.id = ${idOrSlug}`
    : isUsername(idOrSlug)
      ? sql`lower(owner.username) = lower(${idOrSlug})`
      : sql`FALSE`
  const audience = likes ? 'likes_visibility' : 'shares_visibility'
  return sql`SELECT owner.id, owner.shares_visibility FROM (
    SELECT id, shares_visibility, `
    .append(audience)
    .append(sql` AS visibility FROM users owner WHERE `)
    .append(identifier).append(sql`
    AND owner.deleted_at IS NULL
  ) owner WHERE NOT EXISTS (SELECT 1 FROM user_suspensions WHERE user_id = owner.id AND lifted_at IS NULL)
    AND NOT EXISTS (
      SELECT 1 FROM relation__user__block__user
      WHERE deleted_at IS NULL AND (
        (subject_id = ${viewer} AND object_id = owner.id)
        OR (subject_id = owner.id AND object_id = ${viewer})
      )
    )
    AND (
      owner.visibility = 'everyone' OR owner.id = ${viewer}
      OR ${Boolean(currentUser?.roles.includes('administrator'))}
      OR (${viewer}::uuid IS NOT NULL AND (
        owner.visibility = 'users'
        OR (owner.visibility IN ('followers','mutual_followers')
          AND EXISTS (SELECT 1 FROM relation__user__follow__user
            WHERE subject_id = ${viewer} AND object_id = owner.id AND deleted_at IS NULL)
          AND (owner.visibility = 'followers' OR EXISTS (
            SELECT 1 FROM relation__user__follow__user
            WHERE subject_id = owner.id AND object_id = ${viewer} AND deleted_at IS NULL
          ))
        )
      ))
    )`)
}

export async function currentUserCanViewShares(currentUser: BasicUser | null, id: string) {
  const { rows } = await write<{ id: string; shares_visibility: UserPrivacyAudience }>(
    sql`/* currentUserCanViewShares */ `.append(visibleSharerQuery(currentUser, id)),
  )
  return rows.length > 0
}

export async function visibleVouchAuthor(currentUser: BasicUser | null, idOrSlug: string) {
  // Primary: a lagging replica would show vouches to someone just blocked or shut out by privacy.
  const { rows } = await write<{ id: string }>(
    sql`/* visibleVouchAuthor */ `.append(visibleSharerQuery(currentUser, idOrSlug, true)),
  )
  return rows[0]?.id
}
