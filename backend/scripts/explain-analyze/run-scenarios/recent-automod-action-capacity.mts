import assert from 'node:assert/strict'
import { write } from '@data-stores/psql'
import { searchRecentAutomodActions } from '@services/moderation-training/recent-actions'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import {
  cleanupRecentAutomodActionCapacity,
  seedRecentAutomodActionCapacity,
} from '../seed-data/recent-automod-action-capacity.mts'

const SCENARIO = 'recent-automod-actions-at-cap'
const PAGE_LIMIT = 100
const QUERY_NAMES = ['searchRecentAutomodActions:paged', 'searchRecentAutomodActions:stats']

export async function runRecentAutomodActionCapacityScenario(): Promise<void> {
  const { communityIds, postIds, expectedKeys, stats } = await seedRecentAutomodActionCapacity()
  try {
    await write(
      `/* analyzeRecentAutomodActionCapacity */
       ANALYZE posts, post_moderation_versions, post_moderation_dispositions, moderation_training_feedbacks`,
    )
    const { rows } = await write<{
      moderation_training_feedbacks: number
      post_moderation_versions: number
      post_moderation_dispositions: number
      moderator_agents: number
    }>(`/* countRecentAutomodFixtureRelations */
      SELECT (SELECT count(*)::int FROM moderation_training_feedbacks) AS moderation_training_feedbacks,
             (SELECT count(*)::int FROM post_moderation_versions) AS post_moderation_versions,
             (SELECT count(*)::int FROM post_moderation_dispositions) AS post_moderation_dispositions,
             (SELECT count(*)::int FROM moderator_agents) AS moderator_agents`)
    const corpus = rows[0]!
    const feedbackRows = corpus.moderation_training_feedbacks
    registerScenarioContract(SCENARIO, {
      seededRows: corpus,
      crossPartition: {
        posts: 'A recent action can apply to an older post in any partition.',
        agent_moderations:
          'An agent action may use moderation rows from different post partitions.',
      },
      // Keyed NOT EXISTS / latest-feedback anti-join visits feedbacks at most once per active
      // branch (or fewer via idx_moderation_training_feedbacks__post_id at scale), keeps
      // moderator_agents to at most one scan of its rows (skipping the historical_false_positives
      // join when agentSlug is unset), and avoids sequential scans on posts.
      expectations: [
        ...[2, 4, 2, 4].map((branchScans, captureIndex) => ({
          kind: 'maxProcessedRows' as const,
          relation: 'moderation_training_feedbacks',
          captureIndex,
          max:
            branchScans * feedbackRows + (captureIndex % 2 === 0 ? 0 : stats.false_positive_count),
        })),
        {
          kind: 'maxProcessedRows',
          relation: 'moderator_agents',
          captureIndex: 1,
          max: corpus.moderator_agents,
        },
        {
          kind: 'maxProcessedRows',
          relation: 'moderator_agents',
          captureIndex: 3,
          max: corpus.moderator_agents,
        },
        { kind: 'noSeqScan', relation: 'posts' },
      ],
    })
    assert.equal(expectedKeys.length, 205)
    let continuation: string | undefined
    await runAndCapture(
      SCENARIO,
      async () => {
        for (const offset of [0, PAGE_LIMIT]) {
          const page = await searchRecentAutomodActions(communityIds[0]!, {
            limit: PAGE_LIMIT,
            after: continuation,
          })
          assert.deepEqual(
            page.actions.map(action => action.source_key),
            expectedKeys.slice(offset, offset + PAGE_LIMIT),
          )
          assert.equal(page.hasNextPage, true)
          assert.ok(page.endCursor)
          assert.deepEqual(page.stats, stats)
          continuation = page.endCursor
        }
      },
      undefined,
      QUERY_NAMES,
      {
        exactCapturedNames: [...QUERY_NAMES, ...QUERY_NAMES],
        afterCapture: async () => {
          const last = await searchRecentAutomodActions(communityIds[0]!, {
            limit: PAGE_LIMIT,
            after: continuation,
          })
          assert.deepEqual(
            last.actions.map(action => action.source_key),
            expectedKeys.slice(PAGE_LIMIT * 2),
          )
          assert.equal(last.hasNextPage, false)
          assert.equal(last.endCursor, null)
          assert.deepEqual(last.stats, stats)
        },
      },
    )
  } finally {
    await cleanupRecentAutomodActionCapacity(communityIds, postIds)
  }
}
