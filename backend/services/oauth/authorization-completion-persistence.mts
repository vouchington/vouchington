import { readFileSync } from 'node:fs'
import type { QueryExecutor, TransactionQuery } from '@data-stores/psql'
import { hashToken } from '@modules/token-secrets'
import createHttpError from 'http-errors'
import type { OAuthAccount } from '@services/oauth-accounts'
import { getPrivateUserByAny } from '@services/users'
import { getAuthorizationAccount } from './authorization-account-lookup.mts'
import { safeEqual } from '@vouchington/oauth-server'
import { assertCompletionProof } from './authorization-completion-proof.mts'
import type {
  CompletionRow,
  OAuthAuthorizationCompletionOptions,
  PersistedOAuthAuthorizationCompletion,
  StoredOAuthAuthorizationCompletion,
} from './authorization-completion-types.mts'

const getAuthorizationForCompletionSql = readFileSync(
  new URL('./get-authorization-for-completion.sql', import.meta.url),
  'utf8',
)
const readAuthorizationForCompletionSql = readFileSync(
  new URL('./read-authorization-for-completion.sql', import.meta.url),
  'utf8',
)
const expireUncompletedAuthorizationSql = readFileSync(
  new URL('./expire-uncompleted-authorization.sql', import.meta.url),
  'utf8',
)
const persistCompletionResultSql = readFileSync(
  new URL('./persist-completion-result.sql', import.meta.url),
  'utf8',
)

export { getAuthorizationAccount }

const COMPLETION_TOKEN_HASH_PURPOSE = 'oauth-authorization-broker:completion'

export function getAuthorizationForCompletion(
  flowId: string,
  query: TransactionQuery,
): Promise<CompletionRow>
export function getAuthorizationForCompletion(
  flowId: string,
  query: TransactionQuery,
  readyAt: Date,
): Promise<CompletionRow | null>
export async function getAuthorizationForCompletion(
  flowId: string,
  query: TransactionQuery,
  readyAt?: Date,
): Promise<CompletionRow | null> {
  // lock-reason: prevents: two completions attaching an account or issuing sessions from one ready flow; writer: competing completeOAuthAuthorizationTransaction calls
  const { rows } = await query<CompletionRow>(getAuthorizationForCompletionSql, [
    flowId,
    readyAt ?? null,
  ])
  const row = rows[0]
  if (!row && !readyAt) throw createHttpError(404, 'OAuth authorization not found')
  return row ?? null
}

export async function readAuthorizationForCompletion(
  flowId: string,
  query: QueryExecutor,
): Promise<CompletionRow> {
  const { rows } = await query(readAuthorizationForCompletionSql, [flowId])
  const authorization = rows[0] as CompletionRow | undefined
  if (!authorization) throw createHttpError(404, 'OAuth authorization not found')
  return authorization
}

export function assertCompletionCaller(
  authorization: CompletionRow,
  options: OAuthAuthorizationCompletionOptions,
): void {
  const authenticatedReplay = isAuthenticatedCompletionReplay(authorization, options)
  if (
    (authorization.initiating_device_id !== options.deviceId ||
      authorization.initiating_session_id !== options.sessionId) &&
    !authenticatedReplay
  ) {
    throw createHttpError(403, 'OAuth authorization belongs to another session')
  }
  if (
    authorization.purpose !== 'authenticate'
      ? authorization.initiating_user_id !== options.currentUserId
      : options.currentUserId !== undefined && !authenticatedReplay
  ) {
    throw createHttpError(403, 'OAuth authorization ownership changed')
  }
  if (
    (authorization.callback_mode === 'web' && options.completionTokenSource !== 'cookie') ||
    (authorization.callback_mode === 'native' && options.completionTokenSource !== 'body')
  ) {
    throw createHttpError(401, 'OAuth completion credential source is invalid')
  }
  const actualTokenHash = hashToken(
    `${COMPLETION_TOKEN_HASH_PURPOSE}:${authorization.id}`,
    options.completionToken,
  )
  if (
    !authorization.completion_token_hash ||
    !safeEqual(authorization.completion_token_hash, actualTokenHash)
  ) {
    throw createHttpError(401, 'OAuth completion token is invalid')
  }
  assertCompletionProof(authorization, options.completionProofVerifier)
}

function isAuthenticatedCompletionReplay(
  authorization: CompletionRow,
  options: OAuthAuthorizationCompletionOptions,
): boolean {
  return (
    authorization.purpose === 'authenticate' &&
    authorization.status === 'completed' &&
    authorization.result_kind === 'authenticated' &&
    authorization.result_user_id === options.currentUserId &&
    authorization.result_device_id === options.deviceId &&
    authorization.result_session_id === options.sessionId
  )
}

export async function expireUncompletedAuthorization(
  authorizationId: string,
  decisionAt: Date,
  query: TransactionQuery,
): Promise<void> {
  await query(expireUncompletedAuthorizationSql, [authorizationId, decisionAt])
}

export async function persistCompletionResult(
  flowId: string,
  result: PersistedOAuthAuthorizationCompletion,
  query: TransactionQuery,
): Promise<void> {
  const deviceId = result.kind === 'authenticated' ? result.deviceId : null
  const sessionId = result.kind === 'authenticated' ? result.sessionId : null
  const loginAttemptId = result.kind === 'mfa_required' ? result.loginAttemptId : null
  const { rowCount } = await query(persistCompletionResultSql, [
    flowId,
    result.kind,
    result.userId,
    deviceId,
    sessionId,
    loginAttemptId,
  ])
  if (rowCount !== 1) throw createHttpError(409, 'OAuth authorization could not be completed')
}

export function getStoredCompletionResult(
  authorization: CompletionRow,
): StoredOAuthAuthorizationCompletion {
  if (!authorization.result_kind || !authorization.result_user_id) {
    throw new Error('Completed OAuth authorization has no durable result')
  }
  if (authorization.result_kind === 'mfa_required') {
    if (!authorization.login_attempt_id) {
      throw new Error('Completed OAuth MFA authorization has no login attempt')
    }
    return {
      kind: 'mfa_required',
      userId: authorization.result_user_id,
      loginAttemptId: authorization.login_attempt_id,
    }
  }
  if (authorization.result_kind === 'authenticated') {
    if (!authorization.result_device_id || !authorization.result_session_id) {
      throw new Error('Completed OAuth authentication has no durable device or session')
    }
    return {
      kind: 'authenticated',
      userId: authorization.result_user_id,
      deviceId: authorization.result_device_id,
      sessionId: authorization.result_session_id,
      authOrigin: authorization.callback_mode,
    }
  }
  return {
    kind: 'connected',
    userId: authorization.result_user_id,
  }
}

export async function requireCompletionUser(userId: string) {
  const user = await getPrivateUserByAny(userId, { readOnly: false })
  if (!user) throw new Error('Completed OAuth authorization user is missing')
  return user
}

export function getOAuthAccountName(account: OAuthAccount): string {
  return typeof account.provider_user_data.name === 'string' ? account.provider_user_data.name : ''
}
