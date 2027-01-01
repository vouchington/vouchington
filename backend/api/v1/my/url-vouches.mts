import { editUrlVouchNote } from '@services/entity-relations/url-vouch-note'
import { moderatePublicNote } from '@services/openai-moderation/public-note'
import { parseShareNote } from '@services/follower-distributions/send-followers-input'
import type { Context } from '@jongleberry/api-server'
import { admitUrlVouch, vouchForLink } from '@services/entity-relation-actions/url-vouch'
import { assertNotSuspended } from '@services/users'
import { apiQuery } from '../../api-query-contract.mts'
import { defineQueryContract, queryEnum, queryInteger, queryString } from '@vouchington/pagination'
import { prepareQueryForValidation } from '@modules/pagination/prepare-query'
import { getPageTitles, listVouchedLinks, getUrlVouchSummaries } from '@services/web-search'
import app from '../../app.mts'
import {
  parseJsonBody,
  requireAuth,
  requireAuthForSuspendedException,
  validateRequestContract,
} from '../../response-helpers.mts'

const listQuery = defineQueryContract({
  query: queryString({ description: 'Address, title or site:example.com' }),
  sort: queryEnum(['newest', 'oldest'] as const, { default: 'newest' }),
  after: queryString({ description: 'Cursor from page_info.end_cursor' }),
  limit: queryInteger({ minimum: 1, maximum: 100, default: 25 }),
})

app.route('/api/v1/my/url-vouches').get(async (ctx: Context) => {
  apiQuery('GET:/api/v1/my/url-vouches', listQuery)
  const viewer = await requireAuth(ctx, 'GET:/api/v1/my/url-vouches')
  validateRequestContract(ctx, 'GET:/api/v1/my/url-vouches', {
    query: prepareQueryForValidation(ctx.query, listQuery.queryContract),
  })
  ctx.json(
    await listVouchedLinks(viewer.id, {
      query: String(ctx.query.query ?? '').trim(),
      sort: ctx.query.sort === 'oldest' ? 'oldest' : 'newest',
      after: typeof ctx.query.after === 'string' ? ctx.query.after : undefined,
      limit: Number(ctx.query.limit ?? 25),
    }),
  )
})

type VouchForLinkBody = { url: string; note?: string }

// An existing URL is vouched for, and any vouch removed, through the `vouch` bookmark of that URL.
app.route('/api/v1/my/url-vouches').post(async (ctx: Context) => {
  const currentUser = await requireAuth(ctx, 'POST:/api/v1/my/url-vouches')
  assertNotSuspended(currentUser)
  const body = (await parseJsonBody(ctx, '40kb')) as VouchForLinkBody
  validateRequestContract(ctx, 'POST:/api/v1/my/url-vouches', { body })

  const { note } = parseShareNote({ note: body.note })
  const { url_id } = await vouchForLink(currentUser, body.url, note)
  const [summaries, pages] = await Promise.all([
    getUrlVouchSummaries(currentUser.id, [url_id]),
    getPageTitles([url_id]),
  ])
  ctx.setStatus(201)
  ctx.json({ url_id, title: pages[url_id]?.title ?? null, vouches: summaries.get(url_id)! })
})

app.route('/api/v1/my/url-vouches/:id/note').patch(async (ctx: Context) => {
  const user = await requireAuthForSuspendedException(ctx, 'PATCH:/api/v1/my/url-vouches/:id/note')
  const body = (await parseJsonBody(ctx, '24kb')) as { note: string | null }
  validateRequestContract(ctx, 'PATCH:/api/v1/my/url-vouches/:id/note', { path: ctx.params, body })
  if (body.note !== null) await admitUrlVouch(user)
  const note = body.note === null ? null : parseShareNote(body).note!
  if (note) await moderatePublicNote(note)
  await editUrlVouchNote(user.id, ctx.params.id!, note)
  ctx.setStatus(204)
})
