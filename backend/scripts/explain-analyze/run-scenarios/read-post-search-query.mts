import { read } from '@data-stores/psql'
import { buildPostSearchQueryBody } from '@services/posts/search/query-builder'
import type { PostSearchOptions } from '@services/posts/search/types'
import type { BasicUser } from '@services/users/types'
import sql from 'sql-template-strings'

export function readPostSearchQuery<Row extends object = Record<string, unknown>>(
  currentUser: BasicUser | undefined,
  options: PostSearchOptions,
) {
  const { body, inspectedTail } = buildPostSearchQueryBody(currentUser, options)
  if (inspectedTail) return read<Row>(sql`/* buildTopicWalkTailQuery */\n  `.append(body))
  return read<Row>(sql`/* buildPostSearchQuery */\n  `.append(body))
}
