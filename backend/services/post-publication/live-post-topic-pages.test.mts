import { insertTestPostDataTopics } from '../../test-helpers/publication-test-queries.mts'
import {
  createActivePostTopicAliasRelationForTest,
  createTestPost,
  createTestTopicAliasForCategoryMapping,
  createTestTopic,
  createTestUser,
  hardDeleteTestPosts,
  insertTestPost,
  overrideDynamicConfigFieldsForTest,
} from '@voucha/test-helpers'
import { describe, expect, it, onTestFinished } from 'vitest'
import { listLivePostTopicPage } from './live-post-topic-pages.mts'
import { postPublicationWorkConfig } from './work-limits.mts'

describe('live post topic continuation', () => {
  it('reads each current topic once in index order under the configured page bound', async () => {
    const restore = overrideDynamicConfigFieldsForTest(postPublicationWorkConfig, {
      capture_batch_size: 2,
    })
    onTestFinished(restore)
    const user = await createTestUser()
    const nonce = crypto.randomUUID()
    const postId = await insertTestPost({
      title: `Paged topic identities ${nonce}`,
      slug: `paged-topic-identities-${nonce}`,
      markdown: '',
      createdById: user.id,
      postType: 'experience',
    })
    onTestFinished(() => hardDeleteTestPosts([postId]))
    const topics = await Promise.all(
      [0, 1, 2].map(index =>
        createTestTopic({ hostname: `paged-topic-${index}-${nonce}.example.com` }),
      ),
    )
    const expected = topics.map(topic => topic.id).toSorted()
    await insertTestPostDataTopics(postId, expected)

    const first = await listLivePostTopicPage(postId, 'post_data_topics', null)
    expect(first).toEqual({ topicIds: expected.slice(0, 2), cursor: expected[1] })
    const second = await listLivePostTopicPage(postId, 'post_data_topics', first.cursor)
    expect(second).toEqual({ topicIds: expected.slice(2), cursor: null })
  })

  it('advances past an alias without a topic even when the output page is empty', async () => {
    const restore = overrideDynamicConfigFieldsForTest(postPublicationWorkConfig, {
      capture_batch_size: 1,
    })
    onTestFinished(restore)
    const user = await createTestUser()
    const post = await createTestPost({ user })
    onTestFinished(() => hardDeleteTestPosts([post.id]))
    const topicAliasId = await createTestTopicAliasForCategoryMapping({
      alias: `unmapped-${crypto.randomUUID()}`,
    })
    await createActivePostTopicAliasRelationForTest({
      postId: post.id,
      userId: user.id,
      topicAliasId,
    })

    const page = await listLivePostTopicPage(post.id, 'post_alias_relations', null)
    expect(page).toEqual({ topicIds: [], cursor: topicAliasId })
    const next = await listLivePostTopicPage(post.id, 'post_alias_relations', page.cursor)
    expect(next).toEqual({ topicIds: [], cursor: null })
  })
})
