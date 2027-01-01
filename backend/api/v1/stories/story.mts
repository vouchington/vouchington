import { parseRuntimePagination } from '@voucha/api/runtime-pagination'
import { clampAnonLimit } from '@services/pagination'
import app from '../../app.mts'
import { setAnonymousPublicCacheHeaders } from '../../cache-headers.mts'
import { streamJsonObject, type Context } from '@jongleberry/api-server'
import { getOptionalAuthAndRateLimit, validateRequestContract } from '../../response-helpers.mts'
import { apiResponse } from '@vouchington/utils/api-response-contract'
import { apiQuery } from '../../api-query-contract.mts'
import { defineQueryContract, queryUuid } from '@vouchington/pagination'
import { createPaginationParser } from '@modules/pagination'
import { isUUID } from '@modules/utils'
import { getStoryById } from '@services/feeds/rss-feed-items/get-story-by-id'
import {
  getStoryMemberPagesBatch,
  type StoryMemberPage,
} from '@services/feeds/rss-feed-items/story-member-pages'
import { hydrateStoryMemberPage } from '@services/stories/story-page-hydration'
import type { Story } from '@services/stories/types'
import { prepareQueryForValidation } from '@modules/pagination/prepare-query'

const storyMembersParser = createPaginationParser({
  cursor: { type: 'simple' },
  limit: { min: 1, default: 25, max: 25 },
})
const storyMembersQuery = defineQueryContract({ exclude_item_id: queryUuid() })
type StoryPageResponse = { story: Story } & StoryMemberPage &
  Awaited<ReturnType<typeof hydrateStoryMemberPage>>

app.route('/api/v1/stories/:id').get(async (ctx: Context) => {
  apiQuery('GET:/api/v1/stories/:id', storyMembersParser, storyMembersQuery)
  const currentUser = await getOptionalAuthAndRateLimit(ctx, 'GET:/api/v1/stories/:id')
  const storyId = ctx.params.id!
  ctx.assert(isUUID(storyId), 400, 'Invalid story ID')
  const { limit, after } = parseRuntimePagination(storyMembersParser, ctx.query)
  const exclude_item_id = ctx.query.exclude_item_id as string | undefined
  ctx.assert(
    exclude_item_id === undefined || isUUID(exclude_item_id),
    400,
    'Invalid excluded item ID',
  )
  const query = prepareQueryForValidation(ctx.query, {
    ...storyMembersParser.queryContract,
    ...storyMembersQuery.queryContract,
  })
  validateRequestContract(ctx, 'GET:/api/v1/stories/:id', { path: ctx.params, query })
  const story = await getStoryById(storyId)
  setAnonymousPublicCacheHeaders(ctx, currentUser)
  ctx.assert(story, 404, 'Story not found')
  const page = (
    await getStoryMemberPagesBatch(currentUser, [{ story_id: story.id, exclude_item_id, after }], {
      limit: currentUser ? limit : clampAnonLimit(limit),
    })
  )[story.id]!
  const hydrated = await hydrateStoryMemberPage(currentUser, story.id, page.item_ids)
  const output: StoryPageResponse = { story, ...page, ...hydrated }
  ctx.setType('json')
  await ctx.pipeline(streamJsonObject(apiResponse('GET:/api/v1/stories/:id', output)))
})
