import app from '../../app.mts'
import type { Context } from '@jongleberry/api-server'
import { setPrivateNoStoreCacheHeaders } from '../../cache-headers.mts'
import { getCopyrightClaimantTargetsMax } from '@services/copyright-notices/config'
import { getPostContentLimitsConfig } from '@services/post-content-limits'
import { getFollowerDistributionRecipientsMax } from '@services/user-product-limits'

type ContentLimitsResponse = {
  post_images_max: number
  post_markdown_max_length: number
  review_experience_links_max_items: number
  copyright_claimant_targets_max: number
  follower_distribution_recipients_max: number
}

app.route('/api/v1/content-limits').get((ctx: Context) => {
  setPrivateNoStoreCacheHeaders(ctx)
  const { post_images_max, post_markdown_max_length, review_experience_links_max_items } =
    getPostContentLimitsConfig()
  const body: ContentLimitsResponse = {
    post_images_max,
    post_markdown_max_length,
    review_experience_links_max_items,
    copyright_claimant_targets_max: getCopyrightClaimantTargetsMax(),
    follower_distribution_recipients_max: getFollowerDistributionRecipientsMax(),
  }
  ctx.json(body)
})
