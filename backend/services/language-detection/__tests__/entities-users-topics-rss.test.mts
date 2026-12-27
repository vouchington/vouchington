import { randomInt } from 'node:crypto'
import { describe, it, expect, beforeAll } from 'vitest'
import {
  createTestUser,
  createRandomString,
  getLanguageDetectionStateForTest,
  insertLanguageDetectionTopicForTest,
  insertLanguageDetectionUserForTest,
} from '@voucha/test-helpers'
import type { PrivateUser } from '@services/users/types'
import { detectUserLanguage } from '../entities/users.mts'
import { detectTopicLanguage } from '../entities/topics.mts'

const ENGLISH = 'The quick brown fox jumps over the lazy dog near the quiet river bank today'
const GERMAN = 'Die Würde des Menschen ist unantastbar und ihr Schutz ist Verpflichtung aller'

// Topic names are unique case-insensitively, so they need a per-run suffix. Digits only: the detector
// ignores digits, while letters in a random suffix flip the detected language about 1% of the time.
const randomDigits = () => String(randomInt(1_000_000_000, 10_000_000_000))

describe('entity language detection — users, topics', () => {
  let user: PrivateUser

  beforeAll(async () => {
    user = await createTestUser()
  })

  describe('detectUserLanguage', () => {
    it('detects the language and writes columns for user with bio', async () => {
      const random = createRandomString(10)
      const userId = await insertLanguageDetectionUserForTest({
        username: `user-entity-${random}`,
        markdown: ENGLISH,
      })

      await detectUserLanguage(userId)

      const updated = await getLanguageDetectionStateForTest('users', userId)
      expect(updated.lingua_rs_detected_language).toBe('en')
      expect(updated.lingua_rs_input_sha256).toHaveLength(32)
      expect(updated.lingua_rs_detected_at).toBeInstanceOf(Date)
    })

    it('skips detection when sha is already current (idempotency)', async () => {
      const random = createRandomString(10)
      const userId = await insertLanguageDetectionUserForTest({
        username: `user-idem-${random}`,
        markdown: GERMAN,
      })

      await detectUserLanguage(userId)
      const first = await getLanguageDetectionStateForTest('users', userId)
      expect(first.lingua_rs_detected_language).toBe('de')

      await detectUserLanguage(userId)
      expect(await getLanguageDetectionStateForTest('users', userId)).toEqual(first)
    })
  })

  describe('detectTopicLanguage', () => {
    it('detects the language and writes columns for topic without prior detection', async () => {
      const random = createRandomString(10)
      const topicId = await insertLanguageDetectionTopicForTest({
        createdById: user.id,
        name: `${ENGLISH} ${randomDigits()}`,
        slug: `topic-entity-${random}`,
      })

      await detectTopicLanguage(topicId)

      const updated = await getLanguageDetectionStateForTest('topics', topicId)
      expect(updated.lingua_rs_detected_language).toBe('en')
      expect(updated.lingua_rs_input_sha256).toHaveLength(32)
      expect(updated.lingua_rs_detected_at).toBeInstanceOf(Date)
    })

    it('skips detection when sha is already current (idempotency)', async () => {
      const random = createRandomString(10)
      const topicId = await insertLanguageDetectionTopicForTest({
        createdById: user.id,
        name: `${GERMAN} ${randomDigits()}`,
        slug: `idem-topic-${random}`,
      })

      await detectTopicLanguage(topicId)
      const first = await getLanguageDetectionStateForTest('topics', topicId)
      expect(first.lingua_rs_detected_language).toBe('de')

      await detectTopicLanguage(topicId)
      expect(await getLanguageDetectionStateForTest('topics', topicId)).toEqual(first)
    })
  })
})
