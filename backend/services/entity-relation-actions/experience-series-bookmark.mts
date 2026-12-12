import { resolveSeriesRelationship } from '@services/posts/experience-series-relationships'
import assert from 'http-assert'
import { getBookmarksForEntity } from '@services/bookmarks/get'
import { unbookmarkEntity } from '@services/bookmarks/upsert'
import { requireEntityId } from '@services/entity-references'
import { getEntityRelationMetadataOrThrow } from '@services/entity-relations/metadata'
import { getExperienceSeriesForMember } from '@services/posts/experience-series-read'
import type { PrivateUser } from '@services/users/types'
import { upsertPreparedBookmarkActions } from './bookmark.mts'

const TYPE = 'experience_series'

// The REST reference is a visible member. Relationships persist against the series itself.
async function resolveSeries(currentUser: PrivateUser, memberReference: string) {
  const memberId = await requireEntityId('post', memberReference)
  const seriesId = await getExperienceSeriesForMember(currentUser, memberId)
  assert(seriesId, 404, 'Entity not found')
  return { memberId, seriesId }
}

function validatePredicate(predicate: string): 'follow' | 'subscribe' {
  assert(predicate === 'follow' || predicate === 'subscribe', 422, 'Invalid bookmark type.')
  return predicate
}

export async function getExperienceSeriesBookmarks(
  currentUser: PrivateUser,
  memberReference: string,
) {
  const { seriesId } = await resolveSeries(currentUser, memberReference)
  return getBookmarksForEntity(currentUser, TYPE, seriesId)
}

export async function upsertExperienceSeriesBookmark(
  currentUser: PrivateUser,
  memberReference: string,
  predicateInput: string,
) {
  const predicate = validatePredicate(predicateInput)
  const relation = getEntityRelationMetadataOrThrow({
    subjectType: 'user',
    objectType: TYPE,
    predicate,
  })
  const { memberId, seriesId } = await resolveSeries(currentUser, memberReference)
  const [bookmark] = await upsertPreparedBookmarkActions(currentUser, [
    {
      userId: currentUser.id,
      relation,
      type: TYPE,
      targetId: seriesId,
      predicate,
      guard: undefined,
    },
  ])
  assert(bookmark, 404, 'Entity not found')
  // The series key also identifies the first post, which the viewer may be unable to see.
  return { ...bookmark, object_id: memberId }
}

export async function deleteExperienceSeriesBookmark(
  currentUser: PrivateUser,
  memberReference: string,
  predicateInput: string,
) {
  const predicate = validatePredicate(predicateInput)
  const { seriesId } = await resolveSeries(currentUser, memberReference)
  await unbookmarkEntity(currentUser, TYPE, { id: seriesId }, predicate)
}

export async function removeSeriesRelationship(
  user: PrivateUser,
  id: string,
  predicateInput: string,
) {
  const predicate = validatePredicate(predicateInput)
  const seriesId = await resolveSeriesRelationship(user.id, id, predicate)
  if (seriesId) await unbookmarkEntity(user, TYPE, { id: seriesId }, predicate)
}
