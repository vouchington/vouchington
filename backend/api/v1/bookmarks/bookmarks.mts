import { apiHeaders } from '@vouchington/utils/api-response-contract'
import app from '../../app.mts'
import type { Context } from '@jongleberry/api-server'
import { requireAuth, validateRequestContract } from '../../response-helpers.mts'
import { assertNotSuspended } from '@services/users'
import { entityRelationMetadatum } from '@services/entity-relations/metadata'
import type { EntityRelationEntityType } from '@services/entity-relations/config'
import {
  deleteBookmarkAction,
  getBookmarkActionsForEntity,
  upsertBookmarkAction,
} from '@services/entity-relation-actions/bookmark'
import {
  deleteExperienceSeriesBookmark,
  getExperienceSeriesBookmarks,
  upsertExperienceSeriesBookmark,
} from '@services/entity-relation-actions/experience-series-bookmark'

app.route('/api/v1/bookmarks/:entityType/:entityId').get(async (ctx: Context) => {
  const currentUser = await requireAuth(ctx, 'GET:/api/v1/bookmarks/:entityType/:entityId')

  validateRequestContract(ctx, 'GET:/api/v1/bookmarks/:entityType/:entityId', {
    path: ctx.params,
  })
  const { entityType, entityId } = ctx.params

  const hasAnyBookmark = entityRelationMetadatum.some(
    r => r.subject_type === 'user' && r.object_type === entityType && r.is_bookmark,
  )
  ctx.assert(hasAnyBookmark, 422, 'Entity type cannot be bookmarked')

  const bookmarks =
    entityType === 'experience_series'
      ? await getExperienceSeriesBookmarks(currentUser, entityId!)
      : await getBookmarkActionsForEntity(
          currentUser,
          entityType as EntityRelationEntityType,
          entityId!,
        )

  ctx.json({ bookmarks })
})

app
  .route('/api/v1/bookmarks/:entityType/:entityId/:predicate')
  .put(async (ctx: Context) => {
    apiHeaders('PUT:/api/v1/bookmarks/:entityType/:entityId/:predicate', {
      responses: {
        409: { errors: [{ code: 'RELATION_LIMIT_REACHED', message: 'Relation limit reached' }] },
      },
    })
    const currentUser = await requireAuth(
      ctx,
      ctx.params.predicate === 'read'
        ? 'PUT:/api/v1/bookmarks/:entityType/:entityId/read'
        : 'PUT:/api/v1/bookmarks/:entityType/:entityId/:predicate',
    )
    assertNotSuspended(currentUser)
    const viewer = ctx.req.headers['x-expected-viewer-id']
    ctx.assert(viewer === undefined || viewer === currentUser.id, 409, 'Viewer changed')

    validateRequestContract(ctx, 'PUT:/api/v1/bookmarks/:entityType/:entityId/:predicate', {
      path: ctx.params,
    })
    const { entityType, entityId, predicate } = ctx.params

    const bookmark =
      entityType === 'experience_series'
        ? await upsertExperienceSeriesBookmark(currentUser, entityId!, predicate!)
        : await upsertBookmarkAction(
            currentUser,
            { kind: 'first_party' },
            { entityType: entityType!, entityId: entityId!, predicate: predicate! },
          )

    ctx.json({ bookmark })
  })
  .delete(async (ctx: Context) => {
    const currentUser = await requireAuth(
      ctx,
      ctx.params.predicate === 'read'
        ? 'DELETE:/api/v1/bookmarks/:entityType/:entityId/read'
        : 'DELETE:/api/v1/bookmarks/:entityType/:entityId/:predicate',
    )
    assertNotSuspended(currentUser)
    const viewer = ctx.req.headers['x-expected-viewer-id']
    ctx.assert(viewer === undefined || viewer === currentUser.id, 409, 'Viewer changed')

    validateRequestContract(ctx, 'DELETE:/api/v1/bookmarks/:entityType/:entityId/:predicate', {
      path: ctx.params,
    })
    const { entityType, entityId, predicate } = ctx.params

    if (entityType === 'experience_series') {
      await deleteExperienceSeriesBookmark(currentUser, entityId!, predicate!)
    } else {
      await deleteBookmarkAction(currentUser, {
        entityType: entityType!,
        entityId: entityId!,
        predicate: predicate!,
      })
    }

    ctx.setStatus(204)
  })
