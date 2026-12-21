import { topicListData } from '../../topic-list-response.mts'
import { experienceTopicWire } from '../../native-experience-response.mts'
import { setAnonymousPublicCacheHeaders } from '../../cache-headers.mts'
import app from '../../app.mts'
import { streamJsonObject, type Context } from '@jongleberry/api-server'
import { getTopicByAnyCachedBatch, getTopicElectionByIdCachedBatch } from '@services/entity-fetch'
import {
  getEntityRelationsBatch,
  type EntityRelationResult,
} from '@services/entity-relations/query'
import { getTopicExperienceInsightsBatch } from '@services/experiences/insights'
import { indexById } from '@modules/utils'
import { getBookmarksForEntities } from '@services/bookmarks/get'
import { getTopicElectionVotesByUser } from '@services/elections-votes/topic'
import { getOptionalAuthAndRateLimit, validateRequestContract } from '../../response-helpers.mts'
import { entityRelationViewerFor } from '@services/users'
import { defineQueryContract, queryCsvArray, queryString } from '@vouchington/pagination'
import { apiQuery } from '../../api-query-contract.mts'
import { prepareQueryForValidation } from '@modules/pagination/prepare-query'

const compareTopicsQueryContract = defineQueryContract({ slugs: queryCsvArray(queryString()) })

app.route('/api/v1/topics/compare').get(async (ctx: Context) => {
  apiQuery('GET:/api/v1/topics/compare', compareTopicsQueryContract)
  const currentUser = await getOptionalAuthAndRateLimit(ctx, 'GET:/api/v1/topics/compare')
  validateRequestContract(ctx, 'GET:/api/v1/topics/compare', {
    query: prepareQueryForValidation(ctx.query, compareTopicsQueryContract.queryContract),
  })

  const rawSlugs = ctx.query.slugs ? String(ctx.query.slugs) : ''
  if (!rawSlugs) {
    ctx.throw(400, 'Missing required query parameter: slugs')
  }

  const slugs = rawSlugs.split(',').flatMap(s => (s.trim() ? [s.trim()] : []))

  ctx.assert(slugs.length === 2, 400, 'slugs must contain exactly 2 values')
  ctx.assert(slugs[0] !== slugs[1], 400, 'slugs must be different')

  const topicResults = await getTopicByAnyCachedBatch(slugs)
  const topics = topicResults.filter(Boolean)

  if (topics.length < 2) {
    ctx.throw(404, 'One or more topics not found')
  }

  setAnonymousPublicCacheHeaders(ctx, currentUser)

  const [topicA, topicB] = topics
  const viewer = entityRelationViewerFor(currentUser)
  const topicIds = [topicA!.id, topicB!.id]

  const list = topicListData(currentUser, topicIds, Promise.resolve(topics))
  const [labeledTopics, topic_metrics, topic_elections, insights, relations] = await Promise.all([
    list.topics,
    list.metrics.then(indexById),
    getTopicElectionByIdCachedBatch(topicIds).then(indexById),
    getTopicExperienceInsightsBatch(topicIds),
    getEntityRelationsBatch('topic', topicIds, 'category', 'topic', {
      viewer,
      positiveNetVoteScore: true,
      limit: 20,
    }),
  ])

  const categorySlugsA = extractCategorySlugs(relations.get(topicA!.id) ?? [])
  const categorySlugsB = extractCategorySlugs(relations.get(topicB!.id) ?? [])

  const output: Record<string, unknown> = {
    topics: indexById(labeledTopics),
    counts_are_minimum: Boolean(currentUser),
    topic_metrics,
    topic_elections,
    topic_categories: { [topicA!.id]: categorySlugsA, [topicB!.id]: categorySlugsB },
    experience_insights: {
      [topicA!.id]: insights.get(topicA!.id),
      [topicB!.id]: insights.get(topicB!.id),
    },
  }

  if (currentUser) {
    output.bookmarks = getBookmarksForEntities(currentUser, 'topic', topicIds).then(b =>
      Object.keys(b).length > 0 ? b : undefined,
    )
    output.election_votes = getTopicElectionVotesByUser(currentUser.id, topicIds).then(votes => {
      if (votes.length === 0) return undefined
      return Object.fromEntries(votes.map(vote => [vote.entity_id, vote]))
    })
  }

  ctx.setType('json')
  await ctx.pipeline(streamJsonObject(experienceTopicWire(ctx, output)))
})

function extractCategorySlugs(relations: EntityRelationResult[]): string[] {
  return relations.flatMap(relation => {
    const slug = relation.object_data?.['slug']
    return typeof slug === 'string' ? [slug] : []
  })
}
