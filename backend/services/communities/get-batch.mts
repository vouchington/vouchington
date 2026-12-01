import type { QueryOptions } from '@data-stores/psql/types'
import { isUUID } from '@modules/utils'
import createError from 'http-errors'
import { getCommunitiesByAnyMaybeCached } from './get-cached.mts'
import type { CommunityWithOwner } from './get-mapping.mts'

export async function getCommunitiesByIdBatch(
  ids: string[],
  options: QueryOptions = {},
): Promise<Array<CommunityWithOwner | null | undefined>> {
  for (const id of ids) {
    if (!isUUID(id)) throw createError(422, `Invalid community ID: ${id}`)
  }
  return getCommunitiesByAnyMaybeCached(ids, options)
}
