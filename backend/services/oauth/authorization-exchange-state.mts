import { readFileSync } from 'node:fs'
import {
  prepareOAuthAuthorizationClaim,
  settleOAuthAuthorizationExpiry,
} from './authorization-exchange-lifecycle.mts'
import { beginTransaction, write, type OwnedTransaction } from '@data-stores/psql'
import { v7 as uuidv7 } from 'uuid'
import type { BrokerOAuthProvider, BrokerPurpose } from './broker-config.mts'

const claimAuthorizationExchangeSql = readFileSync(
  new URL('./claim-authorization-exchange.sql', import.meta.url),
  'utf8',
)
const unclaimedAuthorizationSql = readFileSync(
  new URL('./unclaimed-authorization.sql', import.meta.url),
  'utf8',
)
const validateExchangeClaimSql = readFileSync(
  new URL('./validate-exchange-claim.sql', import.meta.url),
  'utf8',
)
const rejectExhaustedExchangeSql = readFileSync(
  new URL('./reject-exhausted-exchange.sql', import.meta.url),
  'utf8',
)
const releaseExchangeClaimSql = readFileSync(
  new URL('./release-exchange-claim.sql', import.meta.url),
  'utf8',
)
const lockAuthorizationSql = readFileSync(
  new URL('./lock-authorization.sql', import.meta.url),
  'utf8',
)

export const STALE_EXCHANGE_CLAIM_SECONDS = 60
export const X_MAX_QUEUE_DELAY_SECONDS = 10
export const MAX_EXCHANGE_ATTEMPTS = 5

export type ClaimedOAuthAuthorization = {
  id: string
  provider: BrokerOAuthProvider
  purpose: BrokerPurpose
  initiating_user_id: string | null
  initiating_device_id: string
  initiating_session_id: string
  redirect_uri: string
  callback_code_ciphertext: string
  pkce_verifier_ciphertext: string
  exchange_claim_id: string
}

export async function claimOAuthAuthorizationExchange(
  flowId: string,
): Promise<ClaimedOAuthAuthorization | null> {
  const claimId = uuidv7()
  return withLockedOAuthAuthorization(flowId, async (transaction: OwnedTransaction) => {
    await prepareOAuthAuthorizationClaim(
      transaction,
      flowId,
      STALE_EXCHANGE_CLAIM_SECONDS,
      X_MAX_QUEUE_DELAY_SECONDS,
    )
    const { rows } = await transaction(claimAuthorizationExchangeSql, [
      flowId,
      claimId,
      MAX_EXCHANGE_ATTEMPTS,
      X_MAX_QUEUE_DELAY_SECONDS,
    ])
    const authorization = rows[0] as ClaimedOAuthAuthorization | undefined
    if (!authorization) {
      // Expiry must settle even a claim whose queue ownership write never succeeded.
      await settleOAuthAuthorizationExpiry(
        transaction,
        flowId,
        X_MAX_QUEUE_DELAY_SECONDS,
        STALE_EXCHANGE_CLAIM_SECONDS,
      )
      const { rows: current } = await transaction<{ status: string }>(unclaimedAuthorizationSql, [
        flowId,
      ])
      if (current[0]?.status === 'exchanging') {
        throw new Error('OAuth authorization has an unresolved exchange claim')
      }
      return null
    }
    return authorization
  })
}

/** Fresh authority after queue persistence; stale, expired or superseded claims cannot admit a provider. */
export async function validateOAuthAuthorizationExchangeClaim(
  flowId: string,
  claimId: string,
): Promise<void> {
  await using transaction = await beginTransaction()
  const valid = await readCurrentAdmission()
  await transaction.commit()
  if (!valid) throw new Error('OAuth provider admission lost its current unexpired claim')

  async function readCurrentAdmission(): Promise<boolean> {
    await settleOAuthAuthorizationExpiry(
      transaction,
      flowId,
      X_MAX_QUEUE_DELAY_SECONDS,
      STALE_EXCHANGE_CLAIM_SECONDS,
    )
    const { rows } = await transaction<{ id: string }>(validateExchangeClaimSql, [
      flowId,
      claimId,
      STALE_EXCHANGE_CLAIM_SECONDS,
      X_MAX_QUEUE_DELAY_SECONDS,
    ])
    return rows.length === 1
  }
}

export async function rejectExhaustedOAuthAuthorizationExchange(
  flowId: string,
  claimId: string,
): Promise<boolean> {
  const { rowCount } = await write(rejectExhaustedExchangeSql, [
    flowId,
    claimId,
    MAX_EXCHANGE_ATTEMPTS,
  ])
  return rowCount === 1
}

export async function releaseOAuthAuthorizationExchangeClaim(
  flowId: string,
  claimId: string,
): Promise<void> {
  await write(releaseExchangeClaimSql, [flowId, claimId])
}

/** Own row identity before reading projected attempt history; never borrow a caller executor. */
async function withLockedOAuthAuthorization<Result>(
  flowId: string,
  run: (transaction: OwnedTransaction) => Promise<Result>,
): Promise<Result> {
  // Relies on PostgreSQL's default READ COMMITTED isolation so each statement sees fresh committed state.
  await using transaction = await beginTransaction()
  await lockOAuthAuthorizationForMutation(transaction, flowId)
  const result = await run(transaction)
  await transaction.commit()
  return result
}

/** Acquire the authorization row before authoritative reads. */
async function lockOAuthAuthorizationForMutation(
  transaction: OwnedTransaction,
  flowId: string,
): Promise<void> {
  // lock-reason: prevents: two exchanges issuing downstream tokens for one flow; writer: OAuth authorization exchange.
  await transaction(lockAuthorizationSql, [flowId])
}
