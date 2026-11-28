import type { ExplainResult } from '@vouchington/explain-plan'
import { TOOLS_SEMANTIC_TOPIC_CANDIDATE_LIMIT } from '@services/topics/work-limits'
import { assertBoundedSemanticNearestPlan } from './semantic-nearest.mts'

const SCENARIO_CONFIG: Readonly<Record<string, { lateral: boolean }>> = {
  'tools-topic-search-semantic': { lateral: false },
  'tools-topic-search-by-post-embedding': { lateral: true },
  'tools-topic-search-by-rss-feed-item-embedding': { lateral: true },
}

export function assertToolsSemanticTopicSearchPlan(result: ExplainResult): void {
  const scenarioId = result.scenario_id
  if (scenarioId === undefined) return
  const config = SCENARIO_CONFIG[scenarioId]
  if (!config) return
  assertBoundedSemanticNearestPlan(result, {
    scenarioId,
    relation: 'topics',
    limit: TOOLS_SEMANTIC_TOPIC_CANDIDATE_LIMIT,
    lateral: config.lateral,
  })
}
