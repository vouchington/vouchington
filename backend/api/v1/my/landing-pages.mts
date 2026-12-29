import { withPrimaryReads } from '@data-stores/psql'
import { createPaginationParser } from '@modules/pagination'
import { parseRuntimePagination } from '@voucha/api/runtime-pagination'
import { prepareQueryForValidation } from '@modules/pagination/prepare-query'
import { apiQuery } from '../../api-query-contract.mts'
import app from '../../app.mts'
import type { Context } from '@jongleberry/api-server'
import { parseJsonBody, requireAuth, validateRequestContract } from '../../response-helpers.mts'
import type { ApiUuidContract } from '../../request-contract-types.mts'
import {
  getLandingPageRowForUser,
  createMyLandingPage,
  deleteMyLandingPage,
  getMyLandingPage,
  getMyLandingPageCandidates,
  getLandingPageItemLimit,
  listLandingPagesForUser,
  replaceMyLandingPageItems,
  setMyLandingPageDefault,
  updateMyLandingPage,
} from '@services/my'

type CreateLandingPageRequest = {
  title: string
  subtitle?: string | null
  slug: string
}

type UpdateLandingPageRequest =
  | { is_default: true }
  | { title?: string; subtitle?: string | null; slug?: string }

type LandingPageTopicEntryRequest =
  | { type: 'review'; review_post_id: ApiUuidContract }
  | { type: 'referral_link'; referral_link_id: ApiUuidContract }

type LandingPageItemRequest =
  | { type: 'profile_link'; profile_link_id: ApiUuidContract }
  | { type: 'review'; review_post_id: ApiUuidContract }
  | { type: 'referral_link'; referral_link_id: ApiUuidContract }
  | { type: 'topic_group'; topic_id: ApiUuidContract; entries: LandingPageTopicEntryRequest[] }
  | { type: 'link'; label: string; url: string }

type ReplaceLandingPageItemsRequest = {
  expected_item_ids: ApiUuidContract[]
  items: LandingPageItemRequest[]
}

const candidatePagination = createPaginationParser({
  cursor: { type: 'tier' },
  limit: { min: 1, max: 100, default: 25 },
})

async function handleGetLandingPageCandidates(ctx: Context) {
  const currentUser = await requireAuth(ctx, 'GET:/api/v1/my/landing-pages/candidates')

  apiQuery('GET:/api/v1/my/landing-pages/candidates', candidatePagination)
  const pagination = parseRuntimePagination(candidatePagination, ctx.query)
  const query = prepareQueryForValidation(ctx.query, candidatePagination.queryContract)
  if (ctx.query.limit !== undefined) query.limit = pagination.limit
  validateRequestContract(ctx, 'GET:/api/v1/my/landing-pages/candidates', { query })
  ctx.json(
    await getMyLandingPageCandidates(currentUser.id, {
      limit: pagination.limit,
      after: pagination.after,
    }),
  )
}

async function handleListMyLandingPages(ctx: Context) {
  const currentUser = await requireAuth(ctx, 'GET:/api/v1/my/landing-pages')

  const pages = await listLandingPagesForUser(currentUser.id)
  ctx.json({ results: pages })
}

async function handleCreateMyLandingPage(ctx: Context) {
  const currentUser = await requireAuth(ctx, 'POST:/api/v1/my/landing-pages')

  const body = (await parseJsonBody(ctx, '100kb')) as CreateLandingPageRequest
  validateRequestContract(ctx, 'POST:/api/v1/my/landing-pages', { body })
  const landingPage = await createMyLandingPage(currentUser.id, body)

  ctx.setStatus(201)
  ctx.json({ landing_page: landingPage, item_limit: getLandingPageItemLimit() })
}

async function handleReplaceMyLandingPageItems(ctx: Context) {
  const currentUser = await requireAuth(ctx, 'PUT:/api/v1/my/landing-pages/:pageId/items')
  // A replica may not have a newly created page yet. Check ownership before parsing the body.
  const page = await withPrimaryReads(() =>
    getLandingPageRowForUser(currentUser.id, ctx.params.pageId!),
  )

  const body = (await parseJsonBody(ctx, '1mb')) as ReplaceLandingPageItemsRequest
  validateRequestContract(ctx, 'PUT:/api/v1/my/landing-pages/:pageId/items', {
    path: ctx.params,
    body,
  })

  const landingPage = await replaceMyLandingPageItems(
    currentUser.id,
    ctx.params.pageId!,
    body.expected_item_ids,
    body.items,
    page,
  )

  ctx.json({ landing_page: landingPage, item_limit: getLandingPageItemLimit() })
}

async function handleGetMyLandingPage(ctx: Context) {
  const currentUser = await requireAuth(ctx, 'GET:/api/v1/my/landing-pages/:pageId')
  validateRequestContract(ctx, 'GET:/api/v1/my/landing-pages/:pageId', { path: ctx.params })

  const landingPage = await getMyLandingPage(currentUser.id, ctx.params.pageId!)
  ctx.json({ landing_page: landingPage, item_limit: getLandingPageItemLimit() })
}

async function handleUpdateMyLandingPage(ctx: Context) {
  const currentUser = await requireAuth(ctx, 'PATCH:/api/v1/my/landing-pages/:pageId')
  // Check ownership before parsing the body, then pass the row down to avoid reading it again.
  const page = await getLandingPageRowForUser(currentUser.id, ctx.params.pageId!)

  const body = (await parseJsonBody(ctx, '100kb')) as UpdateLandingPageRequest
  validateRequestContract(ctx, 'PATCH:/api/v1/my/landing-pages/:pageId', {
    path: ctx.params,
    body,
  })

  const landingPage =
    'is_default' in body
      ? await setMyLandingPageDefault(currentUser.id, ctx.params.pageId!)
      : await updateMyLandingPage(currentUser.id, ctx.params.pageId!, body, page)

  ctx.json({ landing_page: landingPage, item_limit: getLandingPageItemLimit() })
}

async function handleDeleteMyLandingPage(ctx: Context) {
  const currentUser = await requireAuth(ctx, 'DELETE:/api/v1/my/landing-pages/:pageId')
  validateRequestContract(ctx, 'DELETE:/api/v1/my/landing-pages/:pageId', { path: ctx.params })

  await deleteMyLandingPage(currentUser.id, ctx.params.pageId!)
  ctx.setStatus(204)
}

app.route('/api/v1/my/landing-pages/candidates').get(handleGetLandingPageCandidates)

app.route('/api/v1/my/landing-pages').get(handleListMyLandingPages).post(handleCreateMyLandingPage)

app.route('/api/v1/my/landing-pages/:pageId/items').put(handleReplaceMyLandingPageItems)

app
  .route('/api/v1/my/landing-pages/:pageId')
  .get(handleGetMyLandingPage)
  .patch(handleUpdateMyLandingPage)
  .delete(handleDeleteMyLandingPage)
