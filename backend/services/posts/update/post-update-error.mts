import createHttpError from 'http-errors'
import { throwPostWriteSerializationConflict } from '../serialization-conflict.mts'

export function mapPostUpdateError(error: unknown): never {
  const pgError = error as { code?: string; constraint?: string }
  if (pgError.code === '23503' && pgError.constraint === 'post_experience_topics_topic_id_fkey') {
    throw createHttpError(422, 'Topic not found')
  }
  throwPostWriteSerializationConflict(error)
}
