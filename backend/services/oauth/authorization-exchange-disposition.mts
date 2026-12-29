import { readFileSync } from 'node:fs'
import { beginTransaction } from '@data-stores/psql'
import {
  MAX_EXCHANGE_ATTEMPTS,
  X_MAX_QUEUE_DELAY_SECONDS,
} from './authorization-exchange-state.mts'

const authorizationExchangeHistorySql = readFileSync(
  new URL('./authorization-exchange-history.sql', import.meta.url),
  'utf8',
)
const expireExchangeCompletionSql = readFileSync(
  new URL('./expire-exchange-completion.sql', import.meta.url),
  'utf8',
)
const disposeExchangeClaimSql = readFileSync(
  new URL('./dispose-exchange-claim.sql', import.meta.url),
  'utf8',
)

export type OAuthExchangeDisposition = 'released' | 'terminal' | 'superseded' | 'missing'

/** Resume only the recorded claim; completed rows and successor claims are never mutated. */
export async function settleOAuthAuthorizationExchangeClaim(
  authorizationId: string,
  claimId: string,
  providerRequestArmed = false,
): Promise<OAuthExchangeDisposition> {
  await using transaction = await beginTransaction()
  const { rows } = await transaction<{
    status: string
    exchange_claim_id: string | null
    exchange_attempts: number
    authorization_expired: boolean
    provider_code_expired: boolean
  }>(authorizationExchangeHistorySql, [authorizationId, X_MAX_QUEUE_DELAY_SECONDS])
  const current = rows[0]
  let disposition: OAuthExchangeDisposition
  if (!current) disposition = 'missing'
  else if (
    current.authorization_expired &&
    ['pending', 'callback_received', 'exchanging', 'completion_ready'].includes(current.status)
  ) {
    const { rowCount } = await transaction(expireExchangeCompletionSql, [
      authorizationId,
      current.exchange_claim_id,
    ])
    if (rowCount !== 1)
      throw new Error('Expired unconsumed OAuth authorization was not settled exactly once')
    disposition = 'terminal'
  } else if (['completion_ready', 'completed', 'rejected', 'expired'].includes(current.status))
    disposition = 'terminal'
  else if (current.exchange_claim_id === null && current.status === 'callback_received')
    disposition = 'released'
  else if (current.exchange_claim_id !== claimId) disposition = 'superseded'
  else {
    const expired = current.authorization_expired
    const codeExpired = !expired && current.provider_code_expired
    const outcomeUnknown = !expired && !codeExpired && providerRequestArmed
    const exhausted =
      !expired &&
      !codeExpired &&
      !outcomeUnknown &&
      current.exchange_attempts >= MAX_EXCHANGE_ATTEMPTS
    const terminal = expired || codeExpired || exhausted || outcomeUnknown
    const { rowCount } = await transaction(disposeExchangeClaimSql, [
      authorizationId,
      claimId,
      expired,
      codeExpired,
      exhausted,
      outcomeUnknown,
    ])
    if (rowCount !== 1)
      throw new Error('Owned OAuth exchange disposition did not update exactly one authorization')
    disposition = terminal ? 'terminal' : 'released'
  }
  await transaction.commit()
  return disposition
}
