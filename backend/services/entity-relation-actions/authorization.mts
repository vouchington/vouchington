import assert from 'http-assert'
import { isUUID } from '@modules/utils'
import { entityRelationMetadatum } from '@services/entity-relations/metadata'
import { getActiveUserIds } from '@services/users/get-public-batch'
import type { PrivateUser } from '@services/users/types'
import {
  getUrlSummariesByIdCachedBatch,
  getRssFeedByIdCachedBatch,
  getTopicByAnyWithRedirectCachedBatch,
  getUrlHostnameByAnyCachedBatch,
} from '@services/entity-fetch'
import { getBookmarkPostVisibility } from '@services/posts/comment-read-state'
import { getVisibleRssFeedItemIds } from '@services/rss-feed-items/get-source-state'
import { queryCachedCommunitiesWithViewer } from '@services/communities/load-with-viewer'
import { currentUserCanViewCommunity } from '@services/communities/authorization'
import { currentUserCanFilterHostnameModeration } from '@services/urls-hostnames'
import { createListBookmarkTargetResolver } from './list-authorization.mts'
import type {
  EntityRelationEntityType,
  EntityRelationPredicateType,
} from '@services/entity-relations/config'

export type BookmarkActionInput = {
  readonly entityType: string
  readonly entityId: string
  readonly predicate: string
  /** The caller read this live, visible entity by name through its cache; skip the guard's read by id. */
  readonly resolved?: boolean
}

type Target = {
  type: EntityRelationEntityType
  entityId: string
  predicate: string
  resolved?: boolean
}

/** Each reader sees only its own type. A failed read rejects only its group's inputs. */
export function resolveBookmarkTargets<T extends Target>(currentUser: PrivateUser, targets: T[]) {
  const groups = Map.groupBy(
    targets.filter(item => !item.resolved),
    item => item.type,
  )
  const resolutions = new Map<T, Promise<string | null>>()
  function resolve(
    type: EntityRelationEntityType,
    read: (ids: string[], group: T[]) => Promise<readonly (string | null)[]>,
  ) {
    const group = groups.get(type)
    if (!group) return
    const ids = read(
      group.map(item => item.entityId),
      group,
    )
    group.forEach((item, index) =>
      resolutions.set(
        item,
        ids.then(values => values[index] ?? null),
      ),
    )
  }
  const allowed = (ids: string[], visible: readonly unknown[]) =>
    ids.map((id, i) => (visible[i] ? id : null))
  resolve('post', async (ids, group) =>
    allowed(ids, await getBookmarkPostVisibility(currentUser, group)),
  )
  resolve('topic', async ids =>
    (await getTopicByAnyWithRedirectCachedBatch(ids)).map(t => t?.topic.id ?? null),
  )
  resolve('user', async ids => {
    const active = await getActiveUserIds(ids)
    return ids.map(id => (active.has(id.toLowerCase()) ? id : null))
  })
  resolve('rss_feed', async ids => allowed(ids, await getRssFeedByIdCachedBatch(ids)))
  resolve('rss_feed_item', async ids => {
    // The replica will do: the feed and search pick their items from it too (read and unread filters
    // use the primary), so a listed item has normally reached it, and a refused bookmark can be retried.
    const visible = await getVisibleRssFeedItemIds(ids)
    return ids.map(id => (visible.has(id.toLowerCase()) ? id : null))
  })
  resolve('url', async ids => {
    const urls = await getUrlSummariesByIdCachedBatch(
      ids,
      currentUserCanFilterHostnameModeration(currentUser),
    )
    const visible = new Set(urls.map(url => url.id))
    return ids.map(id => (visible.has(id.toLowerCase()) ? id : null))
  })
  resolve('url_hostname', async ids =>
    allowed(
      ids,
      (await getUrlHostnameByAnyCachedBatch(ids)).map(
        host =>
          host &&
          ((host.publicly_introduced_at && !host.is_blocked) ||
            currentUserCanFilterHostnameModeration(currentUser)),
      ),
    ),
  )
  resolve('community', async ids => {
    const loaded = await queryCachedCommunitiesWithViewer(ids, currentUser.id, {
      includePendingApplication: true,
      includeActiveBan: !currentUser.roles.includes('administrator'),
    })
    return allowed(
      ids,
      loaded.map(
        row =>
          row &&
          (currentUserCanViewCommunity(
            currentUser,
            row.community,
            row.membership,
            row.hasActiveBan,
          ) ||
            (row.community.visibility === 'private' && row.hasPendingApplication)),
      ),
    )
  })
  resolve('list', createListBookmarkTargetResolver(currentUser.id))
  return resolutions
}

export async function visibleBookmarkTargets(
  currentUser: PrivateUser,
  inputs: readonly BookmarkActionInput[],
) {
  const validated = await Promise.allSettled(
    inputs.map(async input => {
      const { entityType, entityId, predicate } = input
      assert(isUUID(entityId), 422, 'Invalid entity ID')
      const relation = entityRelationMetadatum.find(
        candidate =>
          candidate.subject_type === 'user' &&
          candidate.object_type === entityType &&
          candidate.predicate === predicate &&
          candidate.is_bookmark,
      )
      assert(relation, 422, 'Invalid bookmark type.')
      const type = entityType as EntityRelationEntityType
      return { ...input, relation, type, predicate: predicate as EntityRelationPredicateType }
    }),
  )
  const valid = validated.flatMap(item => (item.status === 'fulfilled' ? [item.value] : []))
  const resolutions = resolveBookmarkTargets(currentUser, valid)
  return Promise.allSettled(
    validated.map(async result => {
      if (result.status === 'rejected') throw result.reason
      const item = result.value
      const targetId = item.resolved ? item.entityId : await resolutions.get(item)
      assert(targetId, 404, 'Entity not found')
      return {
        userId: currentUser.id,
        relation: item.relation,
        type: item.type,
        targetId,
        predicate: item.predicate,
      }
    }),
  )
}
