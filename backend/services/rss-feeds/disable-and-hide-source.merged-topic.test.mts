import { describe, expect, it } from 'vitest'
import { createTestTopic, createTestUser, insertTestRssFeedDirect } from '@voucha/test-helpers'
import { queryRssFeedBaseState } from '@voucha/test-helpers/data-stores/psql/views/view-rss-feed-current-states'
import {
  getTopicDeletionForTest,
  mergeTopicForTest,
} from '@voucha/test-helpers/entities/topics/deletion'
import { disableAndHideSource } from './disable-and-hide-source.mts'

describe('disableAndHideSource merged topics', () => {
  it('disables the feed without soft-deleting its merged topic', async () => {
    const admin = await createTestUser({ administrator: true })
    const [source, destination] = await Promise.all([
      createTestTopic({ user: admin, topic_type: 'rss_feed' }),
      createTestTopic({ user: admin, topic_type: 'rss_feed' }),
    ])
    const feed = await insertTestRssFeedDirect({ topicId: source.id })
    await mergeTopicForTest(source.id, destination.id, admin.id)

    await disableAndHideSource(feed.id)

    expect(await queryRssFeedBaseState(feed.id)).toMatchObject({ is_enabled: false })
    expect(await getTopicDeletionForTest(source.id)).toMatchObject({ deleted_at: null })
  })
})
