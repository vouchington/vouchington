import type { QueryOptions } from '@data-stores/psql'
import createHttpError from 'http-errors'
import type { EntityRelationViewer } from './viewer.mts'
import { assertRelatablePostAccess, loadPostMutationAccess } from './post-access.mts'

export async function loadPostContributionAccess(
  viewer: EntityRelationViewer,
  posts: { readonly subjectIds: readonly string[]; readonly objectIds: readonly string[] },
  options?: QueryOptions,
) {
  if (viewer.kind !== 'user') throw createHttpError(403, 'Forbidden')
  const access = await loadPostMutationAccess(viewer, posts, options, undefined, viewer.userId)
  await assertRelatablePostAccess(viewer, posts, options, access)
  return access
}
