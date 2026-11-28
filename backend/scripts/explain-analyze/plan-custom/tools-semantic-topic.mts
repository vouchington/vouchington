import type { ExplainResult } from '@vouchington/explain-plan'
import { TOOLS_SEMANTIC_TOPIC_CANDIDATE_LIMIT } from '@services/topics/work-limits'
import { assertBoundedSemanticNearestPlan } from './semantic-nearest.mts'

// One soft-deleted and one merged topic seeded at the scenario anchor to exercise the active-topic
// filter inside semantic_nearest.
export const TOOLS_SEMANTIC_INACTIVE_ANCHOR_TOPIC_COUNT = 2

const SCENARIO_CONFIG: Readonly<Record<string, { lateral: boolean; maxProcessed: number }>> = {
  'tools-topic-search-semantic': {
    lateral: false,
    maxProcessed: TOOLS_SEMANTIC_TOPIC_CANDIDATE_LIMIT,
  },
  'tools-topic-search-by-post-embedding': {
    lateral: true,
    maxProcessed: TOOLS_SEMANTIC_TOPIC_CANDIDATE_LIMIT + TOOLS_SEMANTIC_INACTIVE_ANCHOR_TOPIC_COUNT,
  },
  'tools-topic-search-by-rss-feed-item-embedding': {
    lateral: true,
    maxProcessed: TOOLS_SEMANTIC_TOPIC_CANDIDATE_LIMIT + TOOLS_SEMANTIC_INACTIVE_ANCHOR_TOPIC_COUNT,
  },
}

export function assertToolsSemanticTopicSearchPlan(result: ExplainResult): void {
  const scenarioId = result.scenario_id
  if (scenarioId === undefined) {
    throw new Error(`${result.name} is missing scenario_id for toolsSemanticTopic plan gate`)
  }
  const config = SCENARIO_CONFIG[scenarioId]
  if (!config) {
    throw new Error(`Unmapped scenario_id "${scenarioId}" for toolsSemanticTopic plan gate`)
  }
  assertBoundedSemanticNearestPlan(result, {
    scenarioId,
    relation: 'topics',
    limit: TOOLS_SEMANTIC_TOPIC_CANDIDATE_LIMIT,
    maxProcessed: config.maxProcessed,
    lateral: config.lateral,
  })
}
