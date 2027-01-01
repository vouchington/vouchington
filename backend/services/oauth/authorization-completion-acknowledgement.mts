import { readFileSync } from 'node:fs'
import { beginTransaction } from '@data-stores/psql'
import createHttpError from 'http-errors'
import { assertCompletionCaller } from './authorization-completion-persistence.mts'
import type {
  CompletionRow,
  OAuthAuthorizationCompletionOptions,
} from './authorization-completion-types.mts'

const acknowledgeAuthorizationCompletionSql = readFileSync(
  new URL('./acknowledge-authorization-completion.sql', import.meta.url),
  'utf8',
)
const readAuthorizationCompletionAcknowledgementSql = readFileSync(
  new URL('./read-authorization-completion-acknowledgement.sql', import.meta.url),
  'utf8',
)

export async function acknowledgeOAuthAuthorizationCompletion(
  options: OAuthAuthorizationCompletionOptions,
): Promise<void> {
  await using query = await beginTransaction()
  const authorization = await readAcknowledgement()
  assertCompletionCaller(authorization, options)
  const decisionAt = new Date()
  if (authorization.expires_at <= decisionAt) {
    throw createHttpError(410, 'OAuth authorization expired')
  }
  if (authorization.status !== 'completed') {
    throw createHttpError(409, 'OAuth authorization completion is not ready to acknowledge')
  }

  const { rows } = await query<{ expires_at: Date }>(acknowledgeAuthorizationCompletionSql, [
    authorization.id,
    authorization.completion_token_hash,
  ])
  const written = rows[0]
  // The read above passed the caller, status and expiry checks. Only an acknowledgement clears the
  // token hash of a completed row, so a missed UPDATE means a concurrent acknowledgement consumed
  // the credential (or retention deleted the row), which is the 401 a request arriving afterwards
  // gets from the read.
  if (!written) throw createHttpError(401, 'OAuth completion token is invalid')
  if (written.expires_at <= new Date()) throw createHttpError(410, 'OAuth authorization expired')
  await query.commit()

  async function readAcknowledgement(): Promise<CompletionRow> {
    const { rows: current } = await query(readAuthorizationCompletionAcknowledgementSql, [
      options.flowId,
    ])
    const row = current[0] as CompletionRow | undefined
    if (!row) throw createHttpError(404, 'OAuth authorization not found')
    return row
  }
}
