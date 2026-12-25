import { describe, expect, it } from 'vitest'
import { createTestPost, createTestTopic } from '@voucha/test-helpers/entities/create-test-entities'
import {
  createTopHashtagAliasForTest,
  createTopHashtagPostSourceForTest,
  searchAllHashtagPagesForTest,
} from '@voucha/test-helpers/entities/top-hashtags'
import { mergeTopicForTest } from '@voucha/test-helpers/entities/topics/deletion'
import { createTestUser } from '@voucha/test-helpers/entities/users'
import { refreshMaterializedViewForTest } from '@voucha/test-helpers/refresh-materialized-view-for-test'

describe('searchTopHashtags merged topics', () => {
  it('does not link a hashtag to a topic that was merged away', async () => {
    const hashtag = `merged-topic-${crypto.randomUUID()}`
    const admin = await createTestUser()
    const [source, destination] = await Promise.all([
      createTestTopic({ user: admin }),
      createTestTopic({ user: admin }),
    ])
    const aliasId = await createTopHashtagAliasForTest(source.id, hashtag)
    await Promise.all(
      [0, 1, 2].map(async index => {
        const contributor = await createTestUser()
        const post = await createTestPost({ user: contributor!, title: `${hashtag} ${index}` })
        await createTopHashtagPostSourceForTest({
          postId: post.id,
          topicAliasId: aliasId,
          userId: contributor!.id,
          authoredToken: `#${hashtag}`,
        })
      }),
    )
    await refreshMaterializedViewForTest('mv_top_hashtags')
    expect(await searchAllHashtagPagesForTest(hashtag)).toMatchObject([{ topic_id: source.id }])

    await mergeTopicForTest(source.id, destination.id, admin!.id)

    expect(await searchAllHashtagPagesForTest(hashtag)).toMatchObject([
      { topic_alias_id: aliasId, topic_id: null },
    ])
  })
})
