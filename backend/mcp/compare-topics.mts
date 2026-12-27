import { wrapExternalText } from '@vouchington/mcp-server/untrusted'
import type { MergedToolSource } from './create-merged-tool.mts'
import type { BasicUser } from '@services/users/types'
import {
  getTopicExperienceInsightsBatch,
  type TopicExperienceInsights,
} from '@services/experiences/insights'
import { EXPERIENCE_TEMPLATES } from '@ts-shared/experiences'
import { resolveTopics } from '@services/entity-references/resolve-topic'
import { topicReferenceSchema } from './entity-reference-schema.mts'
import { objectSchema, outcomeSchema } from '@vouchington/mcp-server/schema'
import { INSIGHTS_PROPERTIES } from './topic-output-schema-parts.mts'

const VERTICALS = Object.keys(EXPERIENCE_TEMPLATES)

// The REST twin streams an untyped body, so the tool owns this schema.
const comparison = objectSchema({
  topic_id: { type: 'string' },
  topic_name: { anyOf: [{ type: 'string' }, { type: 'null' }] },
  ...INSIGHTS_PROPERTIES,
})

type ToolArgs = {
  topic_id_a: string
  topic_id_b: string
  vertical?: string
}

type TopicComparison = TopicExperienceInsights & {
  topic_id: string
  topic_name: string | null
}

type ToolResult =
  | {
      success: true
      topic_a: TopicComparison
      topic_b: TopicComparison
    }
  | {
      success: false
      error: string
    }

const tool: MergedToolSource<ToolArgs, ToolResult> = {
  schema: {
    description: 'Compare recent public experience statistics (capped).',
    parameters: {
      type: 'object',
      properties: {
        topic_id_a: topicReferenceSchema,
        topic_id_b: topicReferenceSchema,
        vertical: {
          type: 'string',
          enum: VERTICALS,
        },
      },
      required: ['topic_id_a', 'topic_id_b'],
    },
  },
  meta: {
    audience: 'user',
    title: 'Compare Topics',
    requiredScopes: ['topics:read'],
    annotations: { readOnlyHint: true },
    api: [{ method: 'GET', path: '/api/v1/topics/compare' }],
    outputSchema: outcomeSchema('success', { topic_a: comparison, topic_b: comparison }),
  },
  function:
    (_currentUser: BasicUser) =>
    async (args: ToolArgs): Promise<ToolResult> => {
      const [topicA, topicB] = await resolveTopics([args.topic_id_a, args.topic_id_b])
      if (!topicA || !topicB) {
        return { success: false, error: 'Topic not found' }
      }

      const options = { vertical: args.vertical }
      const insights = await getTopicExperienceInsightsBatch([topicA.id, topicB.id], options)
      const insightsA = insights.get(topicA.id)
      const insightsB = insights.get(topicB.id)
      if (!insightsA || !insightsB) return { success: false, error: 'Topic not found' }

      const [nameA, nameB] = await Promise.all([
        wrapExternalText(topicA.name, 'api_response', 'topic_name'),
        wrapExternalText(topicB.name, 'api_response', 'topic_name'),
      ])
      return {
        success: true,
        topic_a: { topic_id: topicA.id, topic_name: nameA, ...insightsA },
        topic_b: { topic_id: topicB.id, topic_name: nameB, ...insightsB },
      }
    },
}

export default tool
