import assert from 'node:assert/strict'
import { invalidate } from '@services/entity-cache/invalidate'
import { getTopicHierarchyEdgesCached } from '@services/topics/hierarchy-cached'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import {
  TOPIC_HIERARCHY_EDGES_CHILD_IDS,
  TOPIC_HIERARCHY_EDGES_PARENT_IDS,
  TOPIC_HIERARCHY_EDGES_TOPIC_ID,
} from '../seed-data/entities.mts'

const scenario = 'topic-hierarchy-edges-cached'

export async function runTopicHierarchyEdgesScenario(): Promise<void> {
  registerScenarioContract(scenario, {
    expectations: [
      {
        kind: 'usesIndexes',
        indexes: [
          'relation__topic__parent__topic_pkey',
          'idx_relation__topic__parent__topic__reverse_index',
          'topics_pkey',
        ],
      },
      // Measured in both force_custom_plan and force_generic_plan: 18 and 16 processed rows (+20%).
      { kind: 'maxProcessedRows', relation: 'relation__topic__parent__topic', max: 22 },
      { kind: 'maxProcessedRows', relation: 'topics', max: 20 },
    ],
  })
  await invalidate.topic_hierarchy(TOPIC_HIERARCHY_EDGES_TOPIC_ID)
  await runAndCapture(
    scenario,
    async () => {
      const edges = await getTopicHierarchyEdgesCached(TOPIC_HIERARCHY_EDGES_TOPIC_ID)
      assert.deepEqual(edges.parent_ids, TOPIC_HIERARCHY_EDGES_PARENT_IDS)
      assert.equal(edges.parent_total, 3)
      assert.deepEqual(edges.child_ids, TOPIC_HIERARCHY_EDGES_CHILD_IDS)
      assert.equal(edges.child_total, 5)
    },
    undefined,
    'getTopicHierarchyEdgesBatch',
  )
}
