import { read } from '@data-stores/psql'
import sql, { type SQLStatement } from 'sql-template-strings'

/** Lists the community id when the visibility predicate, which aliases communities as c, admits it. */
export async function listTestCommunityIdsVisibleWhere(
  communityId: string,
  visibility: SQLStatement,
): Promise<string[]> {
  const { rows } = await read<{ id: string }>(
    sql`/* listTestCommunityIdsVisibleWhere */
    SELECT c.id FROM communities c WHERE c.id = ${communityId} AND `.append(visibility),
    { readOnly: false },
  )
  return rows.map(row => row.id)
}
