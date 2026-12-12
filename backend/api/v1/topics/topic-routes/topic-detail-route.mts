import { apiQuery } from '../../../api-query-contract.mts'
import { defineQueryContract, queryString } from '@vouchington/pagination'
import { clampAnonLimit, getPaginationLimits } from '@services/pagination'
import { experienceTopicWire } from '../../../native-experience-response.mts'
import { streamJsonObject, type Context } from '@jongleberry/api-server'
// Side-effect import: registers the image-exists guard consulted when updateTopic
// receives logo_image_id/hero_image_id changes (topics cannot depend on images).
import '@services/images/register-image-exists-guard'
import { getBookmarksForEntities } from '@services/bookmarks/get'
import { attachTopicProvenance, attachWrittenTopicProvenance } from '@services/content-provenance'
import { getTopicElectionVotesByUser } from '@services/elections-votes/topic'
import {
  getTopicByAnyWithRedirectCached,
  getTopicElectionByIdCachedBatch,
  getTopicMetricsByAnyCached,
} from '@services/entity-fetch'
import { getEntityRelations } from '@services/entity-relations/query'
import { isTopicExperiencesIndexable } from '@services/experiences/topic-indexability'
import renderMarkdown from '@services/markdown'
import { getLatestTopicContentUpdate } from '@services/topic-revisions'
import {
  getReferralProgramAttributes,
  getTopicByAny,
  getTopicHierarchyPages,
  getTopicMetricsByAny,
  getTopicViewerCounts,
  updateTopic,
  type CreateTopicUpdates,
} from '@services/topics'
import { assertNotSuspended, entityRelationViewerFor } from '@services/users'
import app from '../../../app.mts'
import {
  parseJsonBody,
  getOptionalAuthAndRateLimit,
  setAnonymousPublicCacheHeaders,
  requireAuth,
  validateRequestContract,
} from '../../../response-helpers.mts'
import { currentUserCanUpdateTopic } from '@services/topics/authorization'

const hierarchyQuery = defineQueryContract({
  parents_after: queryString(),
  children_after: queryString(),
})

app
  .route('/api/v1/topics/:idOrSlug')
  .get(async (ctx: Context) => {
    const currentUser = await getOptionalAuthAndRateLimit(ctx, 'GET:/api/v1/topics/:idOrSlug')
    apiQuery('GET:/api/v1/topics/:idOrSlug', hierarchyQuery)
    validateRequestContract(ctx, 'GET:/api/v1/topics/:idOrSlug', {
      path: ctx.params,
      query: ctx.query,
    })
    const topicResult = await getTopicByAnyWithRedirectCached(ctx.params.idOrSlug!)
    if (!topicResult) ctx.throw(404, 'Topic not found')
    const { topic, topic_redirect } = topicResult

    setAnonymousPublicCacheHeaders(ctx, currentUser)

    const html = topic.markdown ? await renderMarkdown(topic.markdown) : ''
    const limit = currentUser
      ? getPaginationLimits().default
      : clampAnonLimit(getPaginationLimits().default)
    const { parents, children } = getTopicHierarchyPages(
      topic.id,
      { after: ctx.query.parents_after as string | undefined, limit },
      { after: ctx.query.children_after as string | undefined, limit },
    )
    const topicMetricsPromise = getTopicMetricsByAnyCached(topic.id).then(
      topicMetrics => topicMetrics ?? getTopicMetricsByAny(topic.id),
    )
    const output: Record<string, unknown> = {
      topic: attachTopicProvenance([topic], currentUser).then(([labeled]) => labeled),
      topic_redirect,
      html,
      experiences_indexable: topic.is_noindexed ? false : isTopicExperiencesIndexable(topic.id),
      topic_election: getTopicElectionByIdCachedBatch([topic.id]).then(
        elections => elections[0] ?? null,
      ),
      topic_metrics: Promise.all([
        topicMetricsPromise,
        currentUser ? getTopicViewerCounts(currentUser, topic.id) : Promise.resolve(undefined),
      ]).then(([topicMetrics, viewerCount]) => {
        if (!topicMetrics) return undefined
        if (!viewerCount) return topicMetrics

        const { count_capped, ...viewer_count } = viewerCount
        return {
          ...topicMetrics,
          viewer_count,
          viewer_count_capped: count_capped,
        }
      }),
      topic_categories: getEntityRelations('topic', topic.id, 'category', 'topic', {
        viewer: entityRelationViewerFor(currentUser),
        positiveNetVoteScore: true,
        limit: 20,
      }).then(relations =>
        relations.flatMap(relation => {
          const slug = relation.object_data?.['slug']
          return typeof slug === 'string' ? [slug] : []
        }),
      ),
      topic_parents: parents.then(page => page.results),
      topic_parents_page_info: parents.then(page => page.page_info),
      topic_parents_total_count: parents.then(page => page.total_count),
      topic_children: children.then(page => page.results),
      topic_children_page_info: children.then(page => page.page_info),
      topic_children_total_count: children.then(page => page.total_count),
      topic_content_update: getLatestTopicContentUpdate(topic.id),
      ...(topic.topic_type === 'referral_program'
        ? {
            referral_program_attributes: getReferralProgramAttributes(topic).then(attributes =>
              attributes
                ? {
                    company_topic_id: attributes.company_topic_id ?? null,
                    enabled_at: attributes.enabled_at ?? null,
                    disabled_at: attributes.disabled_at ?? null,
                  }
                : null,
            ),
          }
        : {}),
    }
    if (currentUser) {
      output.bookmarks = getBookmarksForEntities(currentUser, 'topic', [topic.id]).then(b =>
        Object.keys(b).length > 0 ? b : undefined,
      )
      output.election_vote = getTopicElectionVotesByUser(currentUser.id, [topic.id]).then(
        votes => votes[0] ?? null,
      )
    }
    ctx.setType('json')
    await ctx.pipeline(streamJsonObject(experienceTopicWire(ctx, output)))
  })
  .patch(async (ctx: Context) => {
    const currentUser = await requireAuth(ctx, 'PATCH:/api/v1/topics/:idOrSlug')
    ctx.assert(currentUserCanUpdateTopic(currentUser), 403, 'Forbidden')
    assertNotSuspended(currentUser)
    validateRequestContract(ctx, 'PATCH:/api/v1/topics/:idOrSlug', { path: ctx.params })

    const topic = await getTopicByAny(ctx.params.idOrSlug!)
    if (!topic) ctx.throw(404, 'Topic not found')

    const changes = (await parseJsonBody(ctx, '1mb')) as Partial<CreateTopicUpdates>
    validateRequestContract(ctx, 'PATCH:/api/v1/topics/:idOrSlug', { body: changes })
    const updated = await updateTopic(currentUser, topic, changes)

    ctx.json({ topic: await attachWrittenTopicProvenance(updated, currentUser) })
  })
  .delete((ctx: Context) => {
    ctx.set('Allow', 'GET, PATCH')
    ctx.throw(405, 'Topic deletion is intentionally unsupported. Merge topics instead.')
  })
