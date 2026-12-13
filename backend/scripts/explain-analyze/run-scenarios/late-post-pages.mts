import { withRollbackFixture } from './rollback-fixture.mts'
import { write } from '@data-stores/psql'
import { continueAfterFailure as runStep } from '../scenario-failures.mts'
import { seedPostDiscoverySearchFixture } from '../seed-data/post-discovery-search.mts'
import { seedPostTopicSemiJoinFixture } from '../seed-data/post-topic-semi-join-fixture.mts'
import { runPostDiscoverySearchScenarios } from './post-discovery-search.mts'
import { runPostTopicSemiJoinScenarios } from './post-topic-semi-join.mts'
import { runLateCommunityHotScenarios } from './community-hot-pages.mts'

export async function runLatePostPageScenarios(): Promise<void> {
  await runStep('runPostDiscoveryFixtureScenarios', async () => {
    try {
      await withRollbackFixture(async transaction => {
        await seedPostDiscoverySearchFixture(transaction)
        await runPostDiscoverySearchScenarios()
        await runLateCommunityHotScenarios()
        await seedPostTopicSemiJoinFixture(transaction)
        await runPostTopicSemiJoinScenarios(transaction)
      })
    } finally {
      // ANALYZE updates relation tuple counts even when its transaction rolls back.
      await write(`/* restorePostTopicSemiJoinStats */
        ANALYZE topic_aliases, relation__post__category__topic_alias, posts, retained_post_identities,
          community_post_reviews, post_topic_recommendations, communities`)
    }
  })
}
