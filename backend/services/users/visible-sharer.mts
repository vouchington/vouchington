import { write } from '@data-stores/psql'
import { isUsername, isUUID } from '@modules/utils'
import sql from 'sql-template-strings'
import type { BasicUser, UserPrivacyAudience } from './types.mts'

export function visibleSharerQuery(currentUser: BasicUser | null, idOrSlug: string) {
  const viewer = currentUser?.id ?? null
  const identifier = isUUID(idOrSlug)
    ? sql`owner.id = ${idOrSlug}`
    : isUsername(idOrSlug)
      ? sql`lower(owner.username) = lower(${idOrSlug})`
      : sql`FALSE`
  return sql`SELECT owner.id, owner.shares_visibility FROM users owner WHERE `.append(identifier)
    .append(sql`
    AND owner.deleted_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM user_suspensions WHERE user_id = owner.id AND lifted_at IS NULL)
    AND NOT EXISTS (
      SELECT 1 FROM relation__user__block__user
      WHERE deleted_at IS NULL AND (
        (subject_id = ${viewer} AND object_id = owner.id)
        OR (subject_id = owner.id AND object_id = ${viewer})
      )
    )
    AND (
      owner.shares_visibility = 'everyone' OR owner.id = ${viewer}
      OR ${Boolean(currentUser?.roles.includes('administrator'))}
      OR (${viewer}::uuid IS NOT NULL AND (
        owner.shares_visibility = 'users'
        OR (owner.shares_visibility IN ('followers','mutual_followers')
          AND EXISTS (SELECT 1 FROM relation__user__follow__user
            WHERE subject_id = ${viewer} AND object_id = owner.id AND deleted_at IS NULL)
          AND (owner.shares_visibility = 'followers' OR EXISTS (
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
