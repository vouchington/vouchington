import { readFileSync } from 'node:fs'
import type { OwnedTransaction } from '@data-stores/psql'

/** A lost queue marker cannot establish whether a stale claim called its one-shot provider. */
const rejectStaleOAuthAuthorizationExchangeSql = readFileSync(
  new URL('./authorization-exchange-stale.sql', import.meta.url),
  'utf8',
)
const expireOAuthAuthorizationSql = readFileSync(
  new URL('./expire-authorization.sql', import.meta.url),
  'utf8',
)
const rejectExpiredXAuthorizationCodeSql = readFileSync(
  new URL('./reject-expired-x-authorization-code.sql', import.meta.url),
  'utf8',
)

/** Expire first, then fence unknown stale claims before a new authoritative claim statement. */
export async function prepareOAuthAuthorizationClaim(
  transaction: OwnedTransaction,
  flowId: string,
  staleClaimSeconds: number,
  maxQueueDelaySeconds: number,
): Promise<void> {
  await expireOAuthAuthorization(transaction, flowId)
  await transaction(rejectStaleOAuthAuthorizationExchangeSql, [
    flowId,
    staleClaimSeconds,
    maxQueueDelaySeconds,
  ])
}

/** Settle authorization and provider-code expiry before reading admission/history authority. */
export async function settleOAuthAuthorizationExpiry(
  transaction: OwnedTransaction,
  flowId: string,
  maxQueueDelaySeconds: number,
  staleClaimSeconds: number,
): Promise<void> {
  await expireOAuthAuthorization(transaction, flowId)
  await rejectExpiredXAuthorizationCode(
    transaction,
    flowId,
    maxQueueDelaySeconds,
    staleClaimSeconds,
  )
}

async function rejectExpiredXAuthorizationCode(
  transaction: OwnedTransaction,
  flowId: string,
  maxQueueDelaySeconds: number,
  staleClaimSeconds: number,
): Promise<void> {
  await transaction(rejectExpiredXAuthorizationCodeSql, [
    flowId,
    maxQueueDelaySeconds,
    staleClaimSeconds,
  ])
}

async function expireOAuthAuthorization(
  transaction: OwnedTransaction,
  flowId: string,
): Promise<void> {
  await transaction(expireOAuthAuthorizationSql, [flowId])
}
