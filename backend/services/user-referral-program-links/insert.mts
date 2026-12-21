import {
  beginTransaction,
  withTransactionOptions,
  write,
  type QueryOptions,
} from '@data-stores/psql'
import type { TransactionQuery } from '@data-stores/psql/types'
import { CONFLICT, NOT_FOUND } from '@modules/on-error/error-codes'
import { createCodedError } from '@vouchington/sentry'
import sql, { type SQLStatement } from 'sql-template-strings'

async function rethrowInsertError(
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

export async function insertReferralLinks<Row extends Record<string, unknown>>(
  programIds: string[],
  statement: SQLStatement,
  options: QueryOptions = {},
): Promise<Row[]> {
  if (options.query || options.client) {
    return withTransactionOptions(options, async query => {
      await query(sql`/* saveReferralLinkInsert */ SAVEPOINT referral_link_insert`)
      try {
        const { rows } = await write<Row>(statement, { query })
        await query(sql`/* releaseReferralLinkInsert */ RELEASE SAVEPOINT referral_link_insert`)
        return rows
      } catch (err) {
        return rethrowInsertError(err, programIds, query)
      }
    })
  }
  try {
    await using query = await beginTransaction()
    const { rows } = await write<Row>(statement, { query })
    await query.commit()
    return rows
  } catch (err) {
    return rethrowInsertError(err, programIds)
  }
}
