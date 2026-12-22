import { postCommunityContributionSql } from '@modules/feed-query-builders/community-contribution'
import createHttpError from 'http-errors'
import sql, { type SQLStatement } from 'sql-template-strings'
import { write, type QueryOptions } from '@data-stores/psql'

export type PostMutationSnapshot = {
  id: string
  root_post_id: string
  candidate_created_by_id: string | null
  root_created_by_id: string | null
  root_privacy: 'public' | 'private'
}

export type PostMutationAccess = {
  subjectIds: Set<string>
  objectIds: Set<string>
  snapshots: Map<string, PostMutationSnapshot>
}

type AccessGroup = {
  role: 'subject' | 'object'
  ids: readonly string[]
  filter: SQLStatement
  excludedAccessPostTypes?: readonly string[]
}

/** One statement for the relatable filter and the root privacy/creator snapshot. */
export async function selectPostMutationAccess(
  groups: readonly AccessGroup[],
  options?: QueryOptions,
  contributorId?: string,
): Promise<PostMutationAccess> {
  const result: PostMutationAccess = {
    subjectIds: new Set(),
    objectIds: new Set(),
    snapshots: new Map(),
  }
  const populated = groups.filter(group => group.ids.length > 0)
  if (!populated.length) return result
  const query = sql`/* assertPostMutationAccess */ `
  populated.forEach((group, index) => {
    if (index) query.append(' UNION ALL ')
    query
      .append(sql`
      SELECT
        candidate_post.id,
        ${group.role}::text AS role,
        access_post.id AS root_post_id,
        candidate_post.created_by_id AS candidate_created_by_id,
        access_post.created_by_id AS root_created_by_id,
        access_post.privacy AS root_privacy,
        `)
      .append(contributorId ? postCommunityContributionSql(contributorId) : sql`TRUE`)
      .append(sql` AS can_contribute
      FROM posts candidate_post
      JOIN posts access_post ON access_post.id = COALESCE(candidate_post.root_post_id, candidate_post.id)
      WHERE candidate_post.id = ANY(${group.ids}::uuid[])`)
    query.append(sql` AND `).append(group.filter)
    if (group.excludedAccessPostTypes?.length) {
      query.append(
        sql` AND access_post.post_type::text != ALL(${[...group.excludedAccessPostTypes]}::text[])`,
      )
    }
  })
  const { rows } = await write<{
    id: string
    role: 'subject' | 'object'
    root_post_id: string
    candidate_created_by_id: string | null
    root_created_by_id: string | null
    can_contribute: boolean
    root_privacy: 'public' | 'private'
  }>(query, options)
  for (const row of rows) {
    if (!row.can_contribute) throw createHttpError(403, 'Forbidden')
    result[row.role === 'subject' ? 'subjectIds' : 'objectIds'].add(row.id)
    result.snapshots.set(row.id, {
      id: row.id,
      root_post_id: row.root_post_id,
      candidate_created_by_id: row.candidate_created_by_id,
      root_created_by_id: row.root_created_by_id,
      root_privacy: row.root_privacy,
    })
  }
  return result
}
