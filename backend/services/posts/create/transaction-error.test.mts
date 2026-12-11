import { describe, expect, it } from 'vitest'
import { throwPostCreationError } from './transaction-error.mts'

describe('throwPostCreationError', () => {
  it.each(['post_review_topic_ratings_topic_id_fkey', 'post_experience_topics_topic_id_fkey'])(
    'returns an invalid topic response when %s rejects a write',
    constraint => {
      const violation = Object.assign(new Error('Foreign key violation'), {
        code: '23503',
        constraint,
      })
      expect(() => throwPostCreationError(violation, true)).toThrow(
        expect.objectContaining({ status: 422, message: 'Topic not found' }),
      )
    },
  )
})
