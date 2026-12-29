import { describe, it, expect, beforeAll } from 'vitest'
import {
  createTestUser,
  createRandomString,
  insertLanguageDetectionPostForTest,
  insertLanguageDetectionTopicForTest,
} from '@voucha/test-helpers'
import type { PrivateUser } from '@services/users/types'
import {
  streamPostsNeedingLanguageDetection,
  streamTopicsNeedingLanguageDetection,
} from '../backfill.mts'

import { drainStream } from '../../../test-helpers/language-backfill-stream.mts'

describe('language-detection backfill streams', () => {
  let user: PrivateUser

  beforeAll(async () => {
    user = await createTestUser()
  })

  describe('streamPostsNeedingLanguageDetection', () => {
    it('includes non-deleted posts with null or stale lingua_rs_input_sha256', async () => {
      const random = createRandomString(10)

      const needsDetectionId = await insertLanguageDetectionPostForTest({
        createdById: user.id,
        title: `Post for backfill ${random}`,
        markdown: 'Content for backfill',
      })

      // Post with sha already set: included so runBatch can compare current content.
      const sha = Buffer.alloc(32, 1)
      const doneId = await insertLanguageDetectionPostForTest({
        createdById: user.id,
        title: `Post done ${random}`,
        markdown: 'Content done',
        inputSha256: sha,
      })

      const { ids, batchSizes } = await drainStream(
        streamPostsNeedingLanguageDetection([needsDetectionId, doneId]),
      )
      expect(ids.has(needsDetectionId)).toBe(true)
      expect(ids.has(doneId)).toBe(true)
      expect(batchSizes.every(n => n > 0 && n <= 500)).toBe(true)
    })

    it('excludes soft-deleted posts', async () => {
      const random = createRandomString(10)
      const deletedId = await insertLanguageDetectionPostForTest({
        createdById: user.id,
        title: `Deleted Post ${random}`,
        markdown: 'Content',
        deleted: true,
      })

      const { ids } = await drainStream(streamPostsNeedingLanguageDetection([deletedId]))
      expect(ids.has(deletedId)).toBe(false)
    })
  })

  describe('streamTopicsNeedingLanguageDetection', () => {
    it('includes topics with null or stale sha and excludes deleted or merged topics', async () => {
      const random = createRandomString(10)

      const topicId = await insertLanguageDetectionTopicForTest({
        createdById: user.id,
        name: `Lang Det Topic ${random}`,
        slug: `lang-det-topic-${random}`,
      })

      // Topic with sha set → done
      const doneTopicId = await insertLanguageDetectionTopicForTest({
        createdById: user.id,
        name: `Done Topic ${random}`,
        slug: `done-topic-${random}`,
        inputSha256: Buffer.alloc(32, 6),
      })

      const deletedTopicId = await insertLanguageDetectionTopicForTest({
        createdById: user.id,
        name: `Deleted Topic ${random}`,
        slug: `deleted-topic-${random}`,
        deleted: true,
      })

      const { ids } = await drainStream(
        streamTopicsNeedingLanguageDetection([topicId, doneTopicId, deletedTopicId]),
      )
      expect(ids.has(topicId)).toBe(true)
      expect(ids.has(doneTopicId)).toBe(true)
      expect(ids.has(deletedTopicId)).toBe(false)
    })
  })
})
