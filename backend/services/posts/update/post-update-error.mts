import { isForeignKeyViolation } from '@vouchington/postgres'
import createHttpError from 'http-errors'
import { throwPostWriteSerializationConflict } from '@modules/utils/serialization-conflict'

export function mapPostUpdateError(error: unknown): never {
  if (isForeignKeyViolation(error, 'post_experience_topics_topic_id_fkey')) {
    throw createHttpError(422, 'Topic not found')
  }
  throwPostWriteSerializationConflict(error)
}
