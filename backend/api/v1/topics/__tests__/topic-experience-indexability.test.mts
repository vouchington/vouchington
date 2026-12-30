import { randomUUID } from 'node:crypto'
import { describe, expect, it, onTestFinished } from 'vitest'
import { createTestTopic, createTestUser } from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { insertTestExperience } from '@voucha/test-helpers/entities/experiences'
import { invalidateTestTopics } from '@voucha/test-helpers/entities/topics/invalidate'
import { executeTestPublicationChain } from '@voucha/test-helpers/publication-effect-chain'
import { captureAddedPublicationEffectsForScope } from '@voucha/test-helpers/publication-effect-jobs'
import { refresh } from '@services/entity-fetch/refresh'
import { deletePost } from '@services/posts/delete'
import { getPostByAny } from '@services/posts/get'
import { getPrivateUserByAny } from '@services/users/get'
import { suspendUser } from '@services/users/suspension'
import { profileCountConfig } from '@services/users/profile-count-cap'
import { processApplyPostPublicationEffects } from '../../../../workers/post-publication/processors/direct-effects.mts'

async function seedIndexableTopic() {
  const author = await createTestUser()
  const suffix = randomUUID().slice(0, 12)
  const topic = await createTestTopic({ hostname: `indexed-${suffix}.example.com` })
  // Topic lists run by parallel tests can cache this topic's zero counts before its posts exist.
  await refresh.topic_metrics(topic.id)
  const postIds = await Promise.all(
    [0, 1, 2].map(index =>
      insertTestExperience({
        title: `Experience ${suffix} ${index}`,
        slug: `experience-${suffix}-${index}`,
        createdById: author.id,
        topicId: topic.id,
      }),
    ),
  )
  // The raw inserts evict nothing. Eviction blocks older loads from caching, then the refresh
  // caches the counts with these posts.
  await invalidateTestTopics(topic.id)
  await refresh.topic_metrics(topic.id)
  return { author, topicId: topic.id, postIds }
}

async function indexable(topicId: string): Promise<boolean> {
  const response = await createRequest().get(`/api/v1/topics/${topicId}`).expect(200)
  return response.body.experiences_indexable
}

describe('GET /api/v1/topics/:idOrSlug experiences_indexable', () => {
  it('turns off once a counted experience stops being public', async () => {
    const { author, topicId, postIds } = await seedIndexableTopic()
    expect(await indexable(topicId)).toBe(true)
    // The second read is served by the cached metrics.
    expect(await indexable(topicId)).toBe(true)

    const account = await getPrivateUserByAny(author.id, { readOnly: false })
    const post = await getPostByAny(postIds[0]!, { readOnly: false })
    const jobs = await captureAddedPublicationEffectsForScope(post!.id, () =>
      deletePost(account!, post!),
    )
    expect(jobs.length).toBeGreaterThan(0)
    for (const job of jobs)
      await executeTestPublicationChain(job, processApplyPostPublicationEffects)

    expect(await indexable(topicId)).toBe(false)
  })

  it('turns off once the author of the counted experiences is suspended', async () => {
    const { author, topicId } = await seedIndexableTopic()
    const admin = await createTestUser({ administrator: true })
    expect(await indexable(topicId)).toBe(true)

    const jobs = await captureAddedPublicationEffectsForScope(author.id, () =>
      suspendUser(admin, author.id, 'refuse'),
    )
    expect(jobs.length).toBeGreaterThan(0)
    for (const job of jobs)
      await executeTestPublicationChain(job, processApplyPostPublicationEffects)

    expect(await indexable(topicId)).toBe(false)
  })

  it('reads the posts when the profile count cap stops short of the minimum', async () => {
    await profileCountConfig.waitForInitialization()
    onTestFinished(overrideDynamicConfigFieldsForTest(profileCountConfig, { count_cap: 1 }))
    const { topicId } = await seedIndexableTopic()

    expect(await indexable(topicId)).toBe(true)
  })
})
