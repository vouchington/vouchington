import { it, expect, describe, beforeAll } from 'vitest'

import { getTopicMetricsByAny } from '../metrics.mts'

import {
  createTestUser,
  createTestPost,
  createTestTopic,
  createTopHashtagAliasForTest,
  createTopHashtagPostSourceForTest,
  mergeTopicForTest,
} from '@voucha/test-helpers'

import type { PrivateUser } from '@services/users/types'

describe('metrics', () => {
  let user: PrivateUser

  beforeAll(async () => {
    user = await createTestUser()
  })

  describe('getTopicMetricsByAny', () => {
    it('fetches metrics by id', async () => {
      const topic = await createTestTopic({
        user: user,
        name: `Metrics By Id ${Math.random().toString(36).slice(2, 8)}`,
        topic_type: 'topic',
      })

      const metrics = await getTopicMetricsByAny(topic.id)

      expect(metrics?.id).toBe(topic.id)
    })

    it('fetches metrics by slug', async () => {
      const topic = await createTestTopic({
        user: user,
        name: `Metrics By Slug ${Math.random().toString(36).slice(2, 8)}`,
        topic_type: 'topic',
      })

      const metrics = await getTopicMetricsByAny(topic.slug)

      expect(metrics?.id).toBe(topic.id)
    })

    it('counts public posts categorized only through a linked hashtag alias', async () => {
      const topic = await createTestTopic({
        user,
        name: `Metrics Alias Counts ${Math.random().toString(36).slice(2, 8)}`,
        topic_type: 'topic',
      })
      const post = await createTestPost({
        user,
        title: `Metrics Alias Discussion ${Date.now()}`,
        post_type: 'discussion',
        broadcast: 'everyone',
        privacy: 'public',
      })
      const aliasId = await createTopHashtagAliasForTest(topic.id, `metrics-alias-${post.id}`)
      await createTopHashtagPostSourceForTest({
        postId: post.id,
        topicAliasId: aliasId,
        userId: user.id,
        authoredToken: '#metrics-alias',
      })

      const metrics = await getTopicMetricsByAny(topic.id)

      expect(metrics?.count.discussions).toBe(1)
    })

    it('resolves a topic alias to the aliased topic metrics', async () => {
      const topic = await createTestTopic({
        user,
        name: `Metrics Alias Lookup ${Math.random().toString(36).slice(2, 8)}`,
        topic_type: 'topic',
      })
      const alias = `metrics-lookup-${topic.id}`
      await createTopHashtagAliasForTest(topic.id, alias)

      const metrics = await getTopicMetricsByAny(alias)

      expect(metrics?.id).toBe(topic.id)
    })

    it('returns null for a non-existent slug', async () => {
      const metrics = await getTopicMetricsByAny(`nonexistent-${Date.now()}`)

      expect(metrics).toBeNull()
    })

    it('resolves to the destination topic metrics when queried by a merged source id', async () => {
      const source = await createTestTopic({
        user: user,
        name: `Merge Source Id ${Math.random().toString(36).slice(2, 8)}`,
        topic_type: 'topic',
      })
      const destination = await createTestTopic({
        user: user,
        name: `Merge Destination Id ${Math.random().toString(36).slice(2, 8)}`,
        topic_type: 'topic',
      })
      await mergeTopicForTest(source.id, destination.id, user.id)

      const metrics = await getTopicMetricsByAny(source.id)

      expect(metrics?.id).toBe(destination.id)
    })

    it('resolves to the destination topic metrics when queried by a merged source slug', async () => {
      const source = await createTestTopic({
        user: user,
        name: `Merge Source Slug ${Math.random().toString(36).slice(2, 8)}`,
        topic_type: 'topic',
      })
      const destination = await createTestTopic({
        user: user,
        name: `Merge Destination Slug ${Math.random().toString(36).slice(2, 8)}`,
        topic_type: 'topic',
      })
      await mergeTopicForTest(source.id, destination.id, user.id)

      const metrics = await getTopicMetricsByAny(source.slug)

      expect(metrics?.id).toBe(destination.id)
    })
  })
})
