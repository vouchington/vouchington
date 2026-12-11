import type { QueryOptions } from '@data-stores/psql/types'
import type { BasicUser } from '@services/users/types'
import { buildPostSearchQuery } from './query-builder.mts'
import { getTopicWalkRowCap, usesCappedTopicWalk } from './query-builder/topic-walk.mts'
import { executePostSearchQuery } from './execute-query.mts'
import type { PostSearchOptions, PostSearchSort } from './types.mts'
import type { PostSearchCursorRow } from './get-ids-types.mts'

/** The last row a capped topic walk inspected, or undefined when the walk reached the end. */
export async function readInspectedTail(
  currentUser: BasicUser | undefined,
  options: PostSearchOptions,
  sort: PostSearchSort,
  hasSemanticSearch: boolean,
  database: Pick<QueryOptions, 'query'>,
): Promise<PostSearchCursorRow | undefined> {
  if (!usesCappedTopicWalk(options, sort)) return undefined
  const { rows } = await executePostSearchQuery<
    PostSearchCursorRow & { walk_rows: string | number }
  >(
    buildPostSearchQuery(currentUser, { ...options, inspectedTail: true }),
    hasSemanticSearch,
    database,
  )
  const [tail] = rows
  return tail && Number(tail.walk_rows) >= getTopicWalkRowCap() ? tail : undefined
}
