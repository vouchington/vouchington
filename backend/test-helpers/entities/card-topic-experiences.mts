import { createTestUser } from './users.mts'
import { insertTestExperience } from './experiences.mts'
import { insertTestTopic } from './topics/core.mts'
import type { PrivateUser } from '@voucha/types/entities/user'

type InsertTestExperienceInput = Parameters<typeof insertTestExperience>[0]

export type CardTopicFixture = {
  name: string
  slug: string
}

export type CardTopicExperienceFixture = Omit<
  InsertTestExperienceInput,
  'createdById' | 'topicId'
> & {
  topicIndex: number
}

/**
 * Creates one user, one card topic per entry, and the requested experiences.
 * `topicIndex` selects the topic in `topics`. Suites keep their own names, slugs, and result mix.
 */
export async function insertTestCardTopicsWithExperiences(input: {
  topics: readonly CardTopicFixture[]
  experiences: readonly CardTopicExperienceFixture[]
}): Promise<{
  user: PrivateUser
  topicIds: string[]
  postIds: string[]
}> {
  const user = await createTestUser()
  const topicIds: string[] = []
  for (const topic of input.topics) {
    topicIds.push(
      await insertTestTopic({
        name: topic.name,
        slug: topic.slug,
        createdById: user.id,
        topicType: 'card',
      }),
    )
  }

  const postIds: string[] = []
  for (const { topicIndex, ...experience } of input.experiences) {
    const topicId = topicIds[topicIndex]
    if (topicId === undefined) {
      throw new Error(`Card topic fixture index ${topicIndex} is out of range`)
    }
    postIds.push(
      await insertTestExperience({
        ...experience,
        createdById: user.id,
        topicId,
      }),
    )
  }

  return { user, topicIds, postIds }
}
