import onError from '@modules/on-error'
import app from '../../app.mts'
import type { Context } from '@jongleberry/api-server'
import { requireAuth, validateRequestContract } from '../../response-helpers.mts'
import { currentUserCanTriggerCrawl } from '@services/urls'
import {
  currentUserCanViewLatestCrawl,
  currentUserCanViewCrawlHistory,
} from '@services/urls/authorization'
import {
  currentUserCanFilterHostnameModeration,
  stripHostnameElectionFields,
  toPublicViewHostname,
} from '@services/urls-hostnames'
import { getUrlByAnyCached } from '@services/entity-fetch/get'
import {
  enqueueManualUrlCrawlAsCurrentUser,
  getLatestSuccessfulCrawl,
  getLatestSuccessfulPublicUrlCrawlSummary,
} from '@services/crawls'
import { getMembershipByUserId } from '@services/memberships'
import { getRssFeedByUrlId } from '@services/rss-feeds'
import { isReferralLinkUrlId } from '@services/user-referral-program-links'
import { apiResponse } from '@vouchington/utils/api-response-contract'

app.route('/api/v1/urls/:id').get(async ctx => {
  const currentUser = await requireAuth(ctx, 'GET:/api/v1/urls/:id')
  validateRequestContract(ctx, 'GET:/api/v1/urls/:id', { path: ctx.params })

  const canSeeModeration = currentUserCanFilterHostnameModeration(currentUser)
  const canTriggerCrawl = currentUserCanTriggerCrawl(currentUser)
  // Started before the URL read, so a cached URL never leaves it running alone.
  const membershipRead = canTriggerCrawl
    ? Promise.resolve(null)
    : getMembershipByUserId(currentUser.id)
  // A 404 answers without waiting for it, so a late failure is reported here.
  membershipRead.catch(onError)

  const url = await getUrlByAnyCached(ctx.params.id!)
  if (!url) return ctx.throw(404, 'URL not found')
  if (url.hostname?.is_blocked && !canSeeModeration) return ctx.throw(404, 'URL not found')

  const [membership, rssFeed, isReferralLink, latestCrawl] = await Promise.all([
    membershipRead,
    getRssFeedByUrlId(url.id),
    isReferralLinkUrlId(url.id),
    membershipRead.then(found => {
      if (!currentUserCanViewLatestCrawl(currentUser, found)) return null
      return canTriggerCrawl
        ? getLatestSuccessfulCrawl(url.id)
        : getLatestSuccessfulPublicUrlCrawlSummary(url.id)
    }),
  ])
  const canViewLatestCrawl = currentUserCanViewLatestCrawl(currentUser, membership)
  const canViewCrawlHistory = currentUserCanViewCrawlHistory(currentUser, membership)

  const publicUrl = {
    ...url,
    hostname: url.hostname
      ? canSeeModeration
        ? stripHostnameElectionFields(url.hostname)
        : toPublicViewHostname(url.hostname)
      : null,
  }

  const urlType = rssFeed ? 'rss_feed' : isReferralLink ? 'referral_link' : 'url'

  const response = {
    url: publicUrl,
    latest_crawl: latestCrawl,
    can_view_latest_crawl: canViewLatestCrawl,
    can_view_crawl_history: canViewCrawlHistory,
    can_trigger_crawl: canTriggerCrawl,
    url_type: urlType,
    rss_feed_id: rssFeed?.id ?? null,
  }
  return ctx.json(
    canTriggerCrawl ? apiResponse('GET:/api/v1/urls/:id#privileged', response) : response,
  )
})

app.route('/api/v1/urls/:id/crawl').post(async (ctx: Context) => {
  const currentUser = await requireAuth(ctx, 'POST:/api/v1/urls/:id/crawl')
  ctx.assert(currentUserCanTriggerCrawl(currentUser), 403, 'Admin access required')
  validateRequestContract(ctx, 'POST:/api/v1/urls/:id/crawl', { path: ctx.params })

  const result = await enqueueManualUrlCrawlAsCurrentUser(currentUser, ctx.params.id!)

  return ctx.json({ success: true, message: 'Crawl enqueued', ...result })
})
