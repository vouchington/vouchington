import app from '../../app.mts'
import type { Context } from '@jongleberry/api-server'
import { defineQueryContract, queryUuid } from '@vouchington/pagination'
import { prepareQueryForValidation } from '@modules/pagination/prepare-query'
import { listExperienceSubjects } from '@services/experiences/subjects'
import { addApprovedExperienceToProfile } from '@services/experiences/profile-record'
import { apiQuery } from '../../api-query-contract.mts'
import { parseJsonBody, requireAuth, validateRequestContract } from '../../response-helpers.mts'
import {
  getUserFinancialProfile,
  upsertUserFinancialProfile,
  assertValidFinancialProfile,
  type UserFinancialProfileInput,
} from '@services/user-financial-profiles'

type UpdateFinancialProfileRequest = UserFinancialProfileInput
const financialProfileQuery = defineQueryContract({ subject_individual_id: queryUuid() })
const updateFinancialProfileQuery = defineQueryContract({ experience_post_id: queryUuid() })

// GET /api/v1/my/financial-profile
app.route('/api/v1/my/financial-profile').get(async (ctx: Context) => {
  apiQuery('GET:/api/v1/my/financial-profile', financialProfileQuery)
  const currentUser = await requireAuth(ctx, 'GET:/api/v1/my/financial-profile')
  const query = prepareQueryForValidation(ctx.query, financialProfileQuery.queryContract)
  validateRequestContract(ctx, 'GET:/api/v1/my/financial-profile', { query })
  const { subject_individual_id } = query as { subject_individual_id?: string }

  ctx.set('Cache-Control', 'private, no-store')
  const financial_profile = await getUserFinancialProfile(currentUser.id, subject_individual_id)
  ctx.json({ financial_profile })
})

app.route('/api/v1/my/experience-subjects').get(async (ctx: Context) => {
  const currentUser = await requireAuth(ctx, 'GET:/api/v1/my/experience-subjects')
  ctx.set('Cache-Control', 'private, no-store')
  ctx.json({
    results: await listExperienceSubjects(currentUser),
    page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
  })
})

app.route('/api/v1/my/experience-profile-records/:postId').put(async (ctx: Context) => {
  const route = 'PUT:/api/v1/my/experience-profile-records/:postId'
  const currentUser = await requireAuth(ctx, route)
  validateRequestContract(ctx, route, { path: ctx.params })
  await addApprovedExperienceToProfile(currentUser.id, ctx.params.postId!)
  ctx.json({})
})

// PUT /api/v1/my/financial-profile
app.route('/api/v1/my/financial-profile').put(async (ctx: Context) => {
  apiQuery('PUT:/api/v1/my/financial-profile', updateFinancialProfileQuery)
  const currentUser = await requireAuth(ctx, 'PUT:/api/v1/my/financial-profile')

  const body = (await parseJsonBody(ctx, '10kb')) as UpdateFinancialProfileRequest
  const query = prepareQueryForValidation(ctx.query, updateFinancialProfileQuery.queryContract)
  validateRequestContract(ctx, 'PUT:/api/v1/my/financial-profile', { body, query })
  // The schema fixes shapes; the service also enforces value ranges and single-currency money.
  assertValidFinancialProfile(body)

  const financial_profile = await upsertUserFinancialProfile(
    currentUser.id,
    body,
    query.experience_post_id as string | undefined,
  )

  ctx.json({ financial_profile })
})
