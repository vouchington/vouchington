import { write } from '@data-stores/psql'
import type { TransactionQuery } from '@data-stores/psql/types'
import { CONFLICT, NOT_FOUND } from '@modules/on-error/error-codes'
import { createCodedError } from '@vouchington/sentry'
import sql from 'sql-template-strings'

export async function rethrowInsertError(
  error: unknown,
  programIds: string[],
  query?: TransactionQuery,
): Promise<never> {
  const pgError = error as { code?: string; constraint?: string } | null
  if (
    pgError?.code !== '23503' ||
    pgError.constraint !== 'fk_user_referral_program_links__topic_id_enabled'
  )
    throw error

  // The trigger can read the old enabled flag before the FK waits for a status update.
  // The transaction executor remembers the first failed statement. Use its same
  // client directly to roll back to the savepoint and read the committed programs.
  const options = query ? { client: query.client } : {}
  if (query) {
    await write(
      sql`/* rollbackReferralLinkInsert */ ROLLBACK TO SAVEPOINT referral_link_insert`,
      options,
    )
  }
  const ids = [...new Set(programIds)]
  const { rows } = await write<{ topic_id: string }>(
    sql`/* checkReferralLinkPrograms */
    SELECT topic_id FROM referral_program_topics WHERE topic_id = ANY(${ids}::uuid[])`,
    options,
  )
  if (rows.length !== ids.length) throw createCodedError(404, 'Topic not found', NOT_FOUND)
  throw createCodedError(409, 'Referral program status changed. Please retry.', CONFLICT)
}
