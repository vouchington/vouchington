import { getTopicParentsPage, getTopicChildrenPage } from '@services/topics/hierarchy'
import type { PageInfo } from '@voucha/types/pagination'
import type { Topic } from '@services/topics/types'
import { objectSchema } from '@vouchington/mcp-server/schema'
import { markExternalName } from './untrusted-output.mts'
import { componentPropertySchema, componentSchema } from './route-response-schema.mts'

const HIERARCHY_DIRECTIONS = ['parents', 'children', 'both'] as const

export type TopicHierarchyArgs = {
  hierarchy?: (typeof HIERARCHY_DIRECTIONS)[number]
  parents_after?: string
  parents_limit?: number
  children_after?: string
  children_limit?: number
}

type TopicSummary = { id: string; name: string; slug: string; topic_type: string }

export type TopicHierarchyResult = {
  parents?: TopicSummary[]
  children?: TopicSummary[]
  parents_page_info?: PageInfo
  children_page_info?: PageInfo
  parents_total_count?: number
  children_total_count?: number
}

/** The hierarchy arguments of `read_topic (option details)`. Both directions are paged. */
export const HIERARCHY_ARGUMENT_PROPERTIES = {
  hierarchy: {
    type: 'string',
    enum: [...HIERARCHY_DIRECTIONS],
    description: 'Paged parents, children or both.',
  },
  parents_after: { type: 'string', description: 'parents_page_info.end_cursor (parents/both).' },
  parents_limit: {
    type: 'integer',
    minimum: 1,
    description: 'Parents/both: default 25, clamped to 100.',
  },
  children_after: {
    type: 'string',
    description: 'children_page_info.end_cursor (children/both).',
  },
  children_limit: {
    type: 'integer',
    minimum: 1,
    description: 'Children/both: default 25, clamped to 100.',
  },
}

const TOPIC_SUMMARY_SCHEMA = objectSchema({
  id: { type: 'string' },
  name: { type: 'string' },
  slug: { type: 'string' },
  topic_type: componentPropertySchema('TopicBasic', 'topic_type'),
})

/** The optional hierarchy fields of the `read_topic (option details)` result. */
export const HIERARCHY_OUTPUT_PROPERTIES = {
  parents: { type: 'array', items: TOPIC_SUMMARY_SCHEMA },
  children: { type: 'array', items: TOPIC_SUMMARY_SCHEMA },
  parents_total_count: { type: 'integer', minimum: 0 },
  children_total_count: { type: 'integer', minimum: 0 },
  parents_page_info: componentSchema('PageInfo'),
  children_page_info: componentSchema('PageInfo'),
}

export const HIERARCHY_OUTPUT_FIELDS = Object.keys(HIERARCHY_OUTPUT_PROPERTIES)

const summarize = async (topic: Topic): Promise<TopicSummary> => ({
  id: topic.id,
  name: await markExternalName(topic.name),
  slug: topic.slug,
  topic_type: topic.topic_type,
})

/** The parents and/or one page of children the `hierarchy` argument asks for, or nothing. */
export async function getTopicHierarchyResult(
  topicId: string,
  args: TopicHierarchyArgs,
): Promise<TopicHierarchyResult> {
  if (!args.hierarchy) return {}
  const [parents, children] = await Promise.all([
    args.hierarchy === 'children'
      ? null
      : getTopicParentsPage(topicId, { after: args.parents_after, limit: args.parents_limit }),
    args.hierarchy === 'parents'
      ? null
      : getTopicChildrenPage(topicId, { after: args.children_after, limit: args.children_limit }),
  ])

  return {
    ...(parents && {
      parents: await Promise.all(parents.results.map(summarize)),
      parents_page_info: parents.page_info,
      parents_total_count: parents.total_count,
    }),
    ...(children && {
      children: await Promise.all(children.results.map(summarize)),
      children_page_info: children.page_info,
      children_total_count: children.total_count,
    }),
  }
}
