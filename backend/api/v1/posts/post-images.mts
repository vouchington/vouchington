import app from '../../app.mts'
import type { Context } from '@jongleberry/api-server'
import { canViewPost, currentUserCanUpdatePost } from '@services/posts'
import { getPostImages, setPostImages, type PostImageInput } from '@services/posts/images'
import { assertNotSuspended } from '@services/users'
import { getRouteAccessPost, getRoutePostByAnyCached } from '@services/posts/route-access'
import {
  parseJsonBody,
  getOptionalAuthAndRateLimit,
  setAnonymousPublicCacheHeaders,
  requireAuth,
  validateRequestContract,
} from '../../response-helpers.mts'

app.route('/api/v1/posts/:idOrSlug/images').get(async (ctx: Context) => {
  const currentUser = await getOptionalAuthAndRateLimit(ctx, 'GET:/api/v1/posts/:idOrSlug/images')
  validateRequestContract(ctx, 'GET:/api/v1/posts/:idOrSlug/images', { path: ctx.params })
  const { post, root } = await getRoutePostByAnyCached(ctx.params.idOrSlug!)
  ctx.assert(post, 404, 'Post not found')
  ctx.assert(!post.deleted_at, 404, 'Post not found')

  const privacyPost = await getRouteAccessPost(post, root)
  ctx.assert(privacyPost, 404, 'Post not found')
  const readable = await canViewPost(currentUser, privacyPost, {
    includeOwnUnapprovedCommunityPost: true,
  })
  ctx.assert(readable, 404, 'Post not found')

  const images = await getPostImages(post.id)
  setAnonymousPublicCacheHeaders(ctx, currentUser)
  ctx.json({ images })
})

app.route('/api/v1/posts/:idOrSlug/images').put(async (ctx: Context) => {
  const currentUser = await requireAuth(ctx, 'PUT:/api/v1/posts/:idOrSlug/images')
  assertNotSuspended(currentUser)
  validateRequestContract(ctx, 'PUT:/api/v1/posts/:idOrSlug/images', { path: ctx.params })

  const { post, root } = await getRoutePostByAnyCached(ctx.params.idOrSlug!)
  ctx.assert(post, 404, 'Post not found')
  ctx.assert(!post.deleted_at, 404, 'Post not found')
  ctx.assert(await getRouteAccessPost(post, root), 404, 'Post not found')
  ctx.assert(currentUserCanUpdatePost(currentUser, post), 403, 'Forbidden')

  const body = (await parseJsonBody(ctx, '1mb')) as {
    images: PostImageInput[]
    expected_images?: PostImageInput[]
  }
  validateRequestContract(ctx, 'PUT:/api/v1/posts/:idOrSlug/images', {
    body,
    path: ctx.params,
  })

  const result = await setPostImages(currentUser, post, body.images, body.expected_images)
  ctx.json({ images: result })
})
