import { isForeignKeyViolation } from '@vouchington/postgres'
import createHttpError from 'http-errors'
import { throwPostWriteSerializationConflict } from '@modules/utils/serialization-conflict'

export function throwPostCreationError(error: unknown, checkCooldown: boolean): never {
  if (
    isForeignKeyViolation(
      error,
      'post_review_topic_ratings_topic_id_fkey',
      'post_experience_topics_topic_id_fkey',
    )
  ) {
    throw createHttpError(422, 'Topic not found')
  }
  if (isForeignKeyViolation(error)) throw createHttpError(422, 'Image not found or not complete')
  if (checkCooldown) throwPostWriteSerializationConflict(error)
  throw error
}
