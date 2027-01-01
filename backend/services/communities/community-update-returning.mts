import sql, { type SQLStatement } from 'sql-template-strings'
import { communityReturningColumns } from './columns.mts'
import { selectCommunityWithOwner } from './select-community.mts'

/** One statement: the community UPDATE and the owner projection it returns. */
export function communityUpdateReturning(
  annotation: SQLStatement,
  update: SQLStatement,
  options?: { includePriorPublication?: boolean },
): SQLStatement {
  const statement = annotation.append(sql` WITH updated AS (`)
  statement.append(update)
  statement.append(` RETURNING ${communityReturningColumns()}`)
  if (options?.includePriorPublication) {
    statement.append(
      sql`, old.visibility AS prior_visibility, old.slug AS prior_slug, old.profile_image_id AS prior_profile_image_id, old.banner_image_id AS prior_banner_image_id`,
    )
  }
  statement.append(sql`) SELECT `)
  return selectCommunityWithOwner(
    statement,
    options?.includePriorPublication
      ? {
          columns: sql`, c.prior_visibility, c.prior_slug, c.prior_profile_image_id, c.prior_banner_image_id`,
          join: sql``,
        }
      : undefined,
    sql` FROM updated c LEFT JOIN users u ON u.id = c.created_by_id`,
  )
}
