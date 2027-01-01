import type { Context } from '@jongleberry/api-server'
import { vouchForLink } from '@services/entity-relation-actions/url-vouch'
import { assertNotSuspended } from '@services/users'
import { getUrlVouchSummaries } from '@services/web-search'
import app from '../../app.mts'
import { parseJsonBody, requireAuth, validateRequestContract } from '../../response-helpers.mts'

type VouchForLinkBody = { url: string }

// An existing URL is vouched for, and any vouch removed, through the `vouch` bookmark of that URL.
app.route('/api/v1/my/url-vouches').post(async (ctx: Context) => {
  const currentUser = await requireAuth(ctx, 'POST:/api/v1/my/url-vouches')
  assertNotSuspended(currentUser)
  const body = (await parseJsonBody(ctx, '16kb')) as VouchForLinkBody
  validateRequestContract(ctx, 'POST:/api/v1/my/url-vouches', { body })

  const { url_id } = await vouchForLink(currentUser, body.url)
  const summaries = await getUrlVouchSummaries(currentUser.id, [url_id])
  ctx.setStatus(201)
  ctx.json({ url_id, vouches: summaries.get(url_id)! })
})
