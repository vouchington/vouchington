import type { MergedToolSource } from './create-merged-tool.mts'
import type { BasicUser } from '@services/users/types'
import { getTopicExperienceInsights } from '@services/experiences/insights'
import { EXPERIENCE_TEMPLATES } from '@ts-shared/experiences'
import type { Money } from '@ts-shared/money'
import { resolveTopic } from '@services/entity-references/resolve-topic'
import { topicReferenceSchema } from './entity-reference-schema.mts'
import { outcomeSchema } from '@vouchington/mcp-server/schema'
import { INSIGHTS_PROPERTIES } from './topic-output-schema-parts.mts'

const VERTICALS = Object.keys(EXPERIENCE_TEMPLATES)

type ToolArgs = {
  topic_id: string
  vertical?: string
}

type ToolResult =
  | {
      success: true
      topic_id: string
      total_count: number
      approved_count: number
      denied_count: number
      pending_count: number
      outcome_counts: Record<string, number>
      approval_rate: number | null
      median_credit_limits: Money[]
      credit_score_distribution: Record<string, number>
    }
  | {
      success: false
      error: string
    }

const tool: MergedToolSource<ToolArgs, ToolResult> = {
  schema: {
    description: 'Capped recent public counts, approval rate, median limits and credit-score bins.',
    parameters: {
      type: 'object',
      properties: {
        topic_id: topicReferenceSchema,
        vertical: {
          type: 'string',
          enum: VERTICALS,
        },
      },
      required: ['topic_id'],
    },
  },
  meta: {
    audience: 'user',
    title: 'Get Topic Insights',
    requiredScopes: ['topics:read'],
    annotations: { readOnlyHint: true },
    api: null,
    outputSchema: outcomeSchema('success', {
      topic_id: { type: 'string' },
      ...INSIGHTS_PROPERTIES,
    }),
  },
  function:
    (_currentUser: BasicUser) =>
    async (args: ToolArgs): Promise<ToolResult> => {
      const topic = await resolveTopic(args.topic_id)
      if (!topic) {
        return { success: false, error: 'Topic not found' }
      }

      const insights = await getTopicExperienceInsights(topic.id, {
        vertical: args.vertical,
      })

      return {
        success: true,
        topic_id: topic.id,
        ...insights,
      }
    },
}

export default tool
