import app from '../../app.mts'
import type { Context } from '@jongleberry/api-server'
import {
  parseJsonBody,
  getOptionalAuthAndRateLimit,
  setAnonymousPublicCacheHeaders,
  requireAuth,
  validateRequestContract,
} from '../../response-helpers.mts'
import {
  currentUserCanUpdateCommunity,
  getApplicationForm,
  loadCommunityForApplicationQuestions,
  loadCommunityWithViewer,
  setApplicationQuestions,
  type ApplicationQuestionInput,
} from '@services/communities'

app
  .route('/api/v1/communities/:idOrSlug/application-questions')
  .get(async (ctx: Context) => {
    const currentUser = await getOptionalAuthAndRateLimit(
      ctx,
      'GET:/api/v1/communities/:idOrSlug/application-questions',
    )
    validateRequestContract(ctx, 'GET:/api/v1/communities/:idOrSlug/application-questions', {
      path: ctx.params,
    })
    const { idOrSlug } = ctx.params as { idOrSlug: string }

    const community = await loadCommunityForApplicationQuestions(currentUser, idOrSlug)

    const form = await getApplicationForm(community.id, currentUser ? 'primary' : 'replica')

    if (!currentUser && community.visibility === 'public') {
      setAnonymousPublicCacheHeaders(ctx, null)
    } else {
      ctx.set('Cache-Control', 'private, no-store')
    }

    ctx.json(form)
  })
  .put(async (ctx: Context) => {
    const currentUser = await requireAuth(
      ctx,
      'PUT:/api/v1/communities/:idOrSlug/application-questions',
    )

    const { idOrSlug } = ctx.params as { idOrSlug: string }
    const { community, membership } = await loadCommunityWithViewer(idOrSlug, currentUser.id)
    ctx.assert(currentUserCanUpdateCommunity(currentUser, community, membership), 403, 'Forbidden')

    const body = (await parseJsonBody(ctx, '1mb')) as {
      expected_revision: string
      questions: ApplicationQuestionInput[]
    }
    validateRequestContract(ctx, 'PUT:/api/v1/communities/:idOrSlug/application-questions', {
      path: ctx.params,
      body,
    })

    const form = await setApplicationQuestions(
      currentUser.id,
      community.id,
      body.expected_revision,
      body.questions,
    )

    ctx.json(form)
  })
