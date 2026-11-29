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
    statement.append(sql`, old.visibility AS prior_visibility, old.slug AS prior_slug`)
  }
  statement.append(sql`) SELECT `)
  return selectCommunityWithOwner(
    statement,
    options?.includePriorPublication
      ? { columns: sql`, c.prior_visibility, c.prior_slug`, join: sql`` }
      : undefined,
    sql` FROM updated c LEFT JOIN users u ON u.id = c.created_by_id`,
  )
}
