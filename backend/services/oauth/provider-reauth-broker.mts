import { beginTransaction, write, type TransactionQuery } from '@data-stores/psql'
import { createReAuthToken } from '@services/mfa/re-auth'
import type { OAuthAccount } from '@services/oauth-accounts'
import { lockLiveAccountSession } from '@services/mfa/active-account-session'
import createHttpError from 'http-errors'
import { MFA_REAUTH_REQUIRED } from '@modules/on-error/error-codes'
import {
  consumeProviderReAuthChallenge,
  readLinkedProviderReAuthSubject,
} from './provider-reauth-challenge.mts'
import {
  getAuthorizationAccount,
  readAuthorizationForCompletion,
} from './authorization-completion-persistence.mts'
import type { BrokerOAuthProvider } from './broker-config.mts'
import type { CompletionRow } from './authorization-completion-types.mts'

/** A completed callback handoff authorizes one separately authenticated proof retrieval. */
export async function completeBrokerProviderReAuthProof(
  currentUserId: string,
  options: { provider: BrokerOAuthProvider; flowId: string; deviceId: string; sessionId: string },
): Promise<string> {
  // Checked first, so asking before the provider returns does not spend the challenge. A completed
  // authorization keeps its result, so this needs no second read under the lock.
  const authorization = await readAuthorizationForCompletion(options.flowId, write)
  assertCompletedReAuthorization(authorization, currentUserId, options)
  // Consumed before the transaction, so Valkey never runs under the account lock.
  const challenge = await consumeProviderReAuthChallenge({
    userId: currentUserId,
    deviceId: options.deviceId,
    sessionId: options.sessionId,
    flowId: options.flowId,
    provider: options.provider,
  })

  await using query = await beginTransaction()
  // ast-grep-ignore: no-three-sequential-awaits -- the account lock must precede both reads, and the loaded account feeds the linked-account check
  await lockLiveAccountSession(
    currentUserId,
    { sid: options.sessionId, did: options.deviceId },
    query,
  )
  const account = await getAuthorizationAccount(authorization, query)
  const subject = await assertLinkedReAuthAccount(authorization, account, query)
  if (subject !== challenge.providerUserId) throw linkedAccountChanged()
  const token = await createReAuthToken(
    currentUserId,
    { sid: options.sessionId, did: options.deviceId },
    query,
  )
  await query.commit()
  return token
}

/**
 * Checks that the exchanged account is still the one linked to the member, and returns its subject.
 * Only `completeBrokerProviderReAuthProof` compares it with the challenge and grants the proof.
 */
export async function assertLinkedReAuthAccount(
  authorization: CompletionRow,
  account: OAuthAccount,
  query: TransactionQuery,
): Promise<string> {
  const currentUserId = authorization.initiating_user_id
  if (!currentUserId || account.user_id !== currentUserId) {
    throw createHttpError(403, 'Provider account does not match the linked account')
  }
  const subject = await readLinkedProviderReAuthSubject(
    currentUserId,
    authorization.provider,
    query,
  )
  if (account.provider_user_id !== subject) throw linkedAccountChanged()
  return subject
}

function assertCompletedReAuthorization(
  authorization: CompletionRow,
  currentUserId: string,
  options: { provider: BrokerOAuthProvider; deviceId: string; sessionId: string },
): void {
  if (
    authorization.purpose !== 're_auth' ||
    authorization.provider !== options.provider ||
    authorization.initiating_user_id !== currentUserId ||
    authorization.initiating_device_id !== options.deviceId ||
    authorization.initiating_session_id !== options.sessionId
  ) {
    throw createHttpError(403, 'Provider reauthentication belongs to another session', {
      code: MFA_REAUTH_REQUIRED,
    })
  }
  if (authorization.expires_at.getTime() <= Date.now()) {
    throw createHttpError(410, 'Provider reauthentication expired', { code: MFA_REAUTH_REQUIRED })
  }
  if (
    authorization.status !== 'completed' ||
    authorization.result_kind !== 'connected' ||
    authorization.result_user_id !== currentUserId
  ) {
    throw createHttpError(409, 'Provider reauthentication is not complete')
  }
}

function linkedAccountChanged() {
  return createHttpError(403, 'Linked provider account changed during reauthentication')
}
