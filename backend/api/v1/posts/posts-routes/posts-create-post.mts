import { asTopicRecommendationPost } from '@services/topic-recommendations'
import { projectPublicTopicRecommendation } from '@services/topic-recommendations/public-projection'
import { executeCreatePostContribution } from '@services/post-writes/execute'
import type { Context } from '@jongleberry/api-server'
import {
  CONTRIBUTION_ADMISSION_IN_PROGRESS,
  IDENTITY_REQUIRED,
} from '@modules/on-error/error-codes'
import { verifyCaptchaOrAttestation } from '@services/captcha'
import { attachWrittenPostProvenance } from '@services/content-provenance'
import { assessRecaptchaToken } from '@services/recaptcha'
import { admitRouteContribution } from '@services/contribution-gating'
import { isHoneypotTriggered } from '@services/honeypot'
import type { CreatePostInput } from '@services/posts'
import {
  validatePostWriteInput,
  currentUserCanCreatePostWrite,
  postWriteAdmission,
  assertPostWriteBeforeCommit,
} from '@services/post-writes'
import { isSupportedPostType } from '@services/posts/create/validation'
import { assertCanCreateAdminOnlyPostType } from '@services/posts/create/admin-only-post-type'
import {
  assertOfficialAccountCanCreatePost,
  getAuthorizedPostContributionMembershipPlan,
} from '@services/posts/authorization'
import { assertNotSuspended, isAdminUser } from '@services/users'
import { mintUuidv7 as mintUUIDv7 } from '@vouchington/session-jwt'
import app from '../../../app.mts'
import { parseJsonBody, requireAuth, validateRequestContract } from '../../../response-helpers.mts'
import { apiHeaders, apiRequestContract } from '@vouchington/utils/api-response-contract'

type CreatePostRequestBody = CreatePostInput & {
  hp_website?: string
  hp_phone?: string
  cf_turnstile_response?: string
  recaptcha_token?: string
}
import { getRequestContentProvenance } from '@modules/request-client-info/content-provenance'
import { isNativeClientTransportRequest } from '@modules/request-client-info'
import {
  nativeExperiencePostResponse,
  normalizeNativeExperiencePostBody,
} from '@modules/request-client-info/native-experience-wire'

app.route('/api/v1/posts').post(async (ctx: Context) => {
  const isNativeRequest = isNativeClientTransportRequest(ctx.req)
  apiRequestContract<'POST:/api/v1/posts', CreatePostRequestBody>('POST:/api/v1/posts')
  apiHeaders('POST:/api/v1/posts', {
    request: { 'Idempotency-Key': { type: 'string', format: 'uuid' } },
    responses: {
      409: {
        headers: { 'Retry-After': { type: 'integer' } },
        errors: [
          {
            code: 'IDEMPOTENCY_KEY_REUSED',
            message: 'This Idempotency-Key was already used for a different request.',
          },
          {
            code: 'CONTRIBUTION_ADMISSION_IN_PROGRESS',
            message: 'This contribution is still being processed. Please retry.',
          },
        ],
      },
      429: {
        headers: { 'Retry-After': { type: 'integer' } },
        errors: [
          { code: 'POSTING_COOLDOWN', message: 'Please wait before posting again.' },
          {
            code: 'CONTRIBUTION_QUOTA_EXCEEDED',
            message: 'Contribution limit exceeded. Please try again later.',
          },
        ],
      },
    },
  })
  const currentUser = await requireAuth(ctx, 'POST:/api/v1/posts')
  const provenance = getRequestContentProvenance()
  assertNotSuspended(currentUser)
  const membershipPlan = await getAuthorizedPostContributionMembershipPlan(currentUser)
  const parsedBody = await parseJsonBody(ctx, '1mb')
  const body = (
    isNativeRequest ? normalizeNativeExperiencePostBody(parsedBody) : parsedBody
  ) as CreatePostRequestBody
  if (!currentUserCanCreatePostWrite(currentUser, body)) {
    ctx.throw(403, 'An identity is required to create posts', IDENTITY_REQUIRED)
  }

  if (isHoneypotTriggered(body as Record<string, unknown>)) {
    validateRequestContract(ctx, 'POST:/api/v1/posts', { body })
    const now = new Date().toISOString()
    ctx.setStatus(201)
    const post = {
      id: mintUUIDv7(),
      post_type: body.post_type ?? 'discussion',
      title: body.title ?? '',
      markdown: body.markdown ?? '',
      ai_summary_markdown: '',
      parent_post_id: null,
      root_post_id: null,
      community_id: null,
      created_by_id: currentUser.id,
      broadcast: body.broadcast ?? 'everyone',
      privacy: body.privacy ?? 'public',
      is_anonymous: body.is_anonymous ?? false,
      deleted_at: null,
      deleted_by_id: null,
      archived_at: null,
      archived_by_id: null,
      updated_by_id: null,
      clearance_status: 'pending',
      clearance_updated_at: null,
      created_at: now,
      updated_at: now,
    }
    ctx.json({ post: isNativeRequest ? nativeExperiencePostResponse(post) : post })
    return
  }

  ctx.assert(
    body.community_id === undefined,
    422,
    'Use the community posts endpoint to create community posts',
  )
  const admissionPostType = isSupportedPostType(body.post_type) ? body.post_type : 'discussion'
  let rssFeedItem: Awaited<ReturnType<typeof validatePostWriteInput>>
  let isCaptchaExemptCreation = false
  const admission = await admitRouteContribution({
    currentUser,
    membershipPlan,
    ...postWriteAdmission(body, isAdminUser(currentUser)),
    postType: admissionPostType,
    idempotencyKeyHeader: ctx.req.headers['idempotency-key'],
    intent: { route: 'posts.create', body },
    beforeCapacity: async () => {
      // Validation includes mutable topic/category and URL lookups. Keep it after the durable
      // admission claim so committed retries can replay even when referenced entities changed.
      // Newly claimed requests still validate before challenge verification and mutation.
      ctx.assert(
        body.slug === undefined || isAdminUser(currentUser),
        403,
        'Only admins can set a post slug',
      )
      assertCanCreateAdminOnlyPostType(currentUser, body.post_type ?? 'discussion')
      assertOfficialAccountCanCreatePost(currentUser, body.post_type)
      validateRequestContract(ctx, 'POST:/api/v1/posts', { body })
      // The generated contract establishes string/array shape before inspecting user text.
      isCaptchaExemptCreation =
        body.post_type === 'link' &&
        !!body.url_id &&
        !body.url &&
        !body.title?.trim() &&
        !body.markdown?.trim() &&
        !body.images?.length
      rssFeedItem = await validatePostWriteInput(currentUser, body, membershipPlan)
      isCaptchaExemptCreation ||= rssFeedItem !== undefined || body.post_type === 'story'
      if (!isCaptchaExemptCreation)
        await verifyCaptchaOrAttestation(ctx, body, { actionTag: 'posts.create' })
    },
    beforeCommit: async () => {
      await assertPostWriteBeforeCommit(body)
      if (body.post_type !== 'story' && rssFeedItem === undefined)
        await assessRecaptchaToken({
          currentUser,
          token: body.recaptcha_token,
          expectedAction: body.post_type === 'comment' ? 'create_comment' : 'create_post',
          ip: ctx.ip,
        })
    },
    execute: query =>
      executeCreatePostContribution(query, currentUser, provenance, body, membershipPlan, {
        rssFeedItem,
      }),
  })
  if (admission.kind === 'in_progress') {
    ctx.set('Retry-After', String(admission.retryAfterSeconds))
    ctx.throw(
      409,
      'This contribution is still being processed. Please retry.',
      CONTRIBUTION_ADMISSION_IN_PROGRESS,
    )
  }
  // Committed retries skip beforeCapacity and its mutable checks. Validate only
  // the checked-in shape on this replay path, preserving exact replay semantics.
  if (admission.kind === 'replay') validateRequestContract(ctx, 'POST:/api/v1/posts', { body })
  ctx.setStatus(201)
  const post = await attachWrittenPostProvenance(admission.response, currentUser)
  const recommendation = asTopicRecommendationPost(post)
  ctx.assert(
    post.post_type !== 'topic_recommendation' || recommendation,
    500,
    'Invalid recommendation response',
  )
  const responsePost = recommendation ? projectPublicTopicRecommendation(recommendation) : post
  ctx.json({
    post: isNativeRequest ? nativeExperiencePostResponse(responsePost) : responsePost,
  })
})
