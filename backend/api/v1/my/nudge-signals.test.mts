import { describe, it, expect } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestPost,
  createTestTopic,
  createTestUser,
  deleteTestPost,
  followTopic,
  followUser,
  softDeleteEntityRelationTest,
} from '@voucha/test-helpers'
import { entityRelationMetadatum } from '@services/entity-relations/metadata'
import type { PrivateUser } from '@services/users/types'

const FOLLOW_USER_TABLE = entityRelationMetadatum.find(
  m => m.subject_type === 'user' && m.object_type === 'user' && m.predicate === 'follow',
)!.table_name
const FOLLOW_TOPIC_TABLE = entityRelationMetadatum.find(
  m => m.subject_type === 'user' && m.object_type === 'topic' && m.predicate === 'follow',
)!.table_name

async function getSignals(user: PrivateUser) {
  const request = createRequest()
  await request.authenticateAs(user)
  const response = await request.get('/api/v1/my/nudge-signals').expect(200)
  return response.body.nudge_signals
}

async function createUser(): Promise<PrivateUser> {
  const user = await createTestUser()
  if (!user) throw new Error('Failed to create test user')
  return user
}

describe('GET /api/v1/my/nudge-signals', () => {
  it('returns 401 without a session', async () => {
    await createRequest().get('/api/v1/my/nudge-signals').expect(401)
  })

  it('returns false for every signal on a new account', async () => {
    const user = await createUser()

    expect(await getSignals(user)).toEqual({
      has_posted: false,
      follows_users: false,
      follows_topics: false,
    })
  })

  describe('has_posted', () => {
    it.each(['review', 'discussion'] as const)('is true after a %s', async postType => {
      const user = await createUser()
      await createTestPost({ user, post_type: postType })

      expect((await getSignals(user)).has_posted).toBe(true)
    })

    it('is true after a comment', async () => {
      const user = await createUser()
      const root = await createTestPost()
      await createTestPost({
        user,
        post_type: 'comment',
        root_post_id: root.id,
        parent_post_id: root.id,
      })

      expect((await getSignals(user)).has_posted).toBe(true)
    })

    it('is false when the only post is deleted', async () => {
      const user = await createUser()
      const post = await createTestPost({ user, post_type: 'discussion' })
      await deleteTestPost(post.id)

      expect((await getSignals(user)).has_posted).toBe(false)
    })

    it("is false when only someone else's post exists", async () => {
      const user = await createUser()
      await createTestPost({ post_type: 'discussion' })

      expect((await getSignals(user)).has_posted).toBe(false)
    })
  })

  describe('follows_users', () => {
    it('is true after following a user', async () => {
      const [user, followee] = await Promise.all([createUser(), createUser()])
      await followUser(user, followee)

      const signals = await getSignals(user)
      expect(signals.follows_users).toBe(true)
      expect(signals.follows_topics).toBe(false)
    })

    it('is false after the only follow is removed', async () => {
      const [user, followee] = await Promise.all([createUser(), createUser()])
      await followUser(user, followee)
      await softDeleteEntityRelationTest(FOLLOW_USER_TABLE, user.id, followee.id)

      expect((await getSignals(user)).follows_users).toBe(false)
    })

    it('is false when only being followed', async () => {
      const [user, follower] = await Promise.all([createUser(), createUser()])
      await followUser(follower, user)

      expect((await getSignals(user)).follows_users).toBe(false)
    })
  })

  describe('follows_topics', () => {
    it('is true after following a topic', async () => {
      const user = await createUser()
      await followTopic(user, await createTestTopic())

      const signals = await getSignals(user)
      expect(signals.follows_topics).toBe(true)
      expect(signals.follows_users).toBe(false)
    })

    it('is false after the only topic follow is removed', async () => {
      const user = await createUser()
      const topic = await createTestTopic()
      await followTopic(user, topic)
      await softDeleteEntityRelationTest(FOLLOW_TOPIC_TABLE, user.id, topic.id)

      expect((await getSignals(user)).follows_topics).toBe(false)
    })
  })
})
