import { beginTransaction, write } from '@data-stores/psql'
import { continueAfterFailure as runStep } from '../scenario-failures.mts'
import {
  cleanupPostDiscoverySearchFixture,
  seedPostDiscoverySearchFixture,
} from '../seed-data/post-discovery-search.mts'
import { seedPostTopicSemiJoinFixture } from '../seed-data/post-topic-semi-join-fixture.mts'
import { cleanupPostTopicOwnedPosts } from '../seed-data/post-topic-owned-posts.mts'
import { runPostDiscoverySearchScenarios } from './post-discovery-search.mts'
import { runPostTopicSemiJoinScenarios } from './post-topic-semi-join.mts'
import { runLateCommunityHotScenarios } from './community-hot-pages.mts'

/** Keep large owned post cohorts after ordinary captures and separate from each other. */
export async function runLatePostPageScenarios(): Promise<void> {
  await runStep('runPostDiscoveryFixtureScenarios', async () => {
    await cleanupPostTopicOwnedPosts()
    await cleanupPostDiscoverySearchFixture()
    try {
      await seedPostDiscoverySearchFixture()
      await runPostDiscoverySearchScenarios()
      await runLateCommunityHotScenarios()
      await capturePostTopicSemiJoinFixture()
    } finally {
      await cleanupPostTopicOwnedPosts()
      await cleanupPostDiscoverySearchFixture()
    }
  })
}

async function capturePostTopicSemiJoinFixture(): Promise<void> {
  try {
    await using transaction = await beginTransaction()
    await seedPostTopicSemiJoinFixture(transaction)
    await runPostTopicSemiJoinScenarios(transaction)
  } finally {
    await write(`/* restorePostTopicSemiJoinStats */
      ANALYZE topic_aliases, relation__post__category__topic_alias, posts`)
  }
}
