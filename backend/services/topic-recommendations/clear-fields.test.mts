import { describe, expect, it } from 'vitest'
import { createTestUser, WEB_PROVENANCE } from '@voucha/test-helpers'
import { createTestTopicRecommendation } from '@voucha/test-helpers/topic-recommendation-fixtures'
import { prepareTopicRecommendation, updateTopicRecommendation } from './index.mts'

async function setup() {
  const user = await createTestUser()
  const slug = `clear-${crypto.randomUUID()}`
  const post = await createTestTopicRecommendation(
    prepareTopicRecommendation,
    user,
    WEB_PROVENANCE,
    {
      markdown: slug,
      topic_title: slug,
      topic_slug: slug,
      topic_type: 'referral_program',
      topic_markdown: 'Description',
      topic_hostname: 'example.org',
      example_referral_link: 'https://example.org/ref',
    },
  )
  return (changes: Parameters<typeof updateTopicRecommendation>[2]) =>
    updateTopicRecommendation(user, post, changes)
}
describe('recommendation PATCH clears', () => {
  it('clears the description', async () => {
    const update = await setup()
    expect((await update({ topic_markdown: '' })).topic_recommendation.topic_markdown).toBeNull()
  })
  it('clears the primary hostname', async () => {
    const update = await setup()
    expect((await update({ topic_hostname: '' })).topic_recommendation.hostname_id).toBeNull()
  })
  it('clears the example when leaving referral programs', async () => {
    const update = await setup()
    expect(
      (await update({ topic_type: 'topic', example_referral_link: '' })).topic_recommendation
        .example_referral_link,
    ).toBeNull()
  })
  it('reports the required example when the type remains a referral program', async () => {
    const update = await setup()
    await expect(update({ example_referral_link: '' })).rejects.toMatchObject({
      status: 422,
      message: 'example_referral_link is required for referral_program topics',
    })
  })
})
