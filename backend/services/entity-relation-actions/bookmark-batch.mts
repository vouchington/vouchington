import { getBookmarksWorkLimit } from '@services/bookmarks/work-limits'
import type { PrivateUser } from '@services/users/types'
import assert from 'http-assert'
import { isHttpError } from 'http-errors'
import { prepareBookmarkActions, upsertPreparedBookmarkActions } from './bookmark.mts'

export async function upsertBookmarkBatch(
  currentUser: PrivateUser,
  input: { entity_type: string; predicate: string; entity_ids: string[] },
): Promise<string[]> {
  const limit = getBookmarksWorkLimit('set_bookmark_max_targets')
  assert(input.entity_ids.length <= limit, 422, `At most ${limit} targets`)
  const targets = [...new Set(input.entity_ids.map(id => id.toLowerCase()))].map(entityId => ({
    entityId,
    entityType: input.entity_type,
    predicate: input.predicate,
  }))
  const prepared = await prepareBookmarkActions(currentUser, { kind: 'first_party' }, targets)
  const present = prepared.flatMap(result => {
    if (result.status === 'fulfilled') return [result.value]
    if (isHttpError(result.reason) && result.reason.status === 404) return []
    throw result.reason
  })
  return (await upsertPreparedBookmarkActions(currentUser, present)).flatMap(relation =>
    relation ? [relation.object_id] : [],
  )
}
