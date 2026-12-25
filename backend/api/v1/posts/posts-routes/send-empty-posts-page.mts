import { streamJsonObject, type Context } from '@jongleberry/api-server'
import { isAdminUser } from '@services/users'
import type { PrivateUser } from '@services/users/types'
import { setPublicCacheHeaders } from '../../../cache-headers.mts'
import { EMPTY_PAGE_INFO } from '../../../response-helpers.mts'
import type { PostsResponseInput } from './posts-response-types.mts'

/** The `GET /api/v1/posts` body when no post can match the search. */
export async function sendEmptyPostsPage(
  ctx: Context,
  currentUser: PrivateUser | null | undefined,
): Promise<void> {
  if (!currentUser) setPublicCacheHeaders(ctx)
  const output: PostsResponseInput = {
    results: [],
    page_info: EMPTY_PAGE_INFO,
    posts: {},
    posts_metrics: {},
    post_elections: {},
    markdown_to_html: {},
    post_link_embeds: {},
    post_hacker_news_references: {},
  }

  if (isAdminUser(currentUser ?? null)) {
    output.post_moderations = {}
    output.agent_moderation_elections = {}
  }

  ctx.setType('json')
  await ctx.pipeline(streamJsonObject(output))
}
