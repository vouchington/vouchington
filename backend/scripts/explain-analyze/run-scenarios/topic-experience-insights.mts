import assert from 'node:assert/strict'
import { beginTransaction } from '@data-stores/psql'
import { insertTestExperience } from '@voucha/test-helpers/entities/experiences'
import { insertTestTopic } from '@voucha/test-helpers/entities/topics'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { getTopicExperienceInsights } from '@services/experiences/insights'
import { topicExperienceInsightsConfig } from '@services/experiences/insights-config'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture, seedUser } from '../run-support.mts'

const ROW_CAP = 8
const SEEDED_POINTS = 12

/** One topic, with more eligible points than the cap, so the lateral limit is visible. */
export async function runTopicExperienceInsightsScenario(): Promise<void> {
  await topicExperienceInsightsConfig.waitForInitialization()
  const restore = overrideDynamicConfigFieldsForTest(topicExperienceInsightsConfig, {
    row_cap: ROW_CAP,
  })
  try {
    await using transaction = await beginTransaction()
    const suffix = crypto.randomUUID().slice(0, 8)
    const topicId = await insertTestTopic(
      {
        name: `Insights plan ${suffix}`,
        slug: `insights-plan-${suffix}`,
        createdById: seedUser.id,
        topicType: 'card',
      },
      { query: transaction },
    )
    for (let index = 0; index < SEEDED_POINTS; index++) {
      await insertTestExperience(
        {
          title: `Insights plan ${suffix} ${index}`,
          slug: `insights-plan-${suffix}-${index}`,
          createdById: seedUser.id,
          vertical: 'credit_card',
          topicId,
          result: 'approved',
          creditScoreRange: '670-739',
          creditLimit: { amount: 100_000 + index, currency: 'usd' },
        },
        { query: transaction },
      )
    }
    registerScenarioContract('topic-experience-insights', {
      expectations: [
        { kind: 'noSeqScan', relation: 'post_experience_topics' },
        {
          kind: 'maxProcessedRows',
          relation: 'post_experience_topics',
          max: ROW_CAP,
        },
      ],
    })
    await runAndCapture(
      'topic-experience-insights',
      async () => {
        const insights = await getTopicExperienceInsights(topicId, { query: transaction })
        assert.equal(insights.total_count, ROW_CAP)
      },
      undefined,
      undefined,
      { transaction },
    )
  } finally {
    restore()
  }
}
