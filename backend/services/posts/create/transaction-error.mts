import createHttpError from 'http-errors'
import { throwPostWriteSerializationConflict } from '@modules/utils/serialization-conflict'

export function throwPostCreationError(error: unknown, checkCooldown: boolean): never {
  const pgError = error as { code?: string; constraint?: string } | null
  if (pgError?.code === '23503') {
    if (
      pgError.constraint === 'post_review_topic_ratings_topic_id_fkey' ||
      pgError.constraint === 'post_experience_topics_topic_id_fkey'
    ) {
      throw createHttpError(422, 'Topic not found')
    }
    throw createHttpError(422, 'Image not found or not complete')
  }
  if (checkCooldown) throwPostWriteSerializationConflict(error)
  throw error
}
