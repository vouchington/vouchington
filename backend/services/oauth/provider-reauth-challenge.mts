import { assertReadableAccountSession } from '@services/mfa/active-account-session'
import { createHash, randomBytes } from 'node:crypto'
import { write, type QueryExecutor } from '@data-stores/psql'
import { sessionValkeyClient } from '@data-stores/valkey/clients'
import { getAndDelete } from '@data-stores/valkey/idempotency-key'
import {
  hashProviderReAuthNonce,
  type OAuthProviderReAuthContext,
} from '@services/oauth-accounts/reauthentication'
import { providerTableConfigs, type OAuthProvider } from '@services/oauth-accounts'
import { REAUTH_TTL_SECONDS } from '@services/mfa/re-auth'
import { TimeUnit } from '@valkey/valkey-glide'
import createHttpError from 'http-errors'
import { MFA_REAUTH_REQUIRED } from '@modules/on-error/error-codes'

export type ProviderReAuthIdentity = {
  userId: string
  deviceId: string
  sessionId: string
  flowId: string
  provider: OAuthProvider
}

export type ProviderReAuthChallenge = ProviderReAuthIdentity & OAuthProviderReAuthContext

type PreparedProviderReAuthChallenge = { nonce: string; challenge: ProviderReAuthChallenge }

export async function createProviderReAuthChallenge(
  identity: ProviderReAuthIdentity,
): Promise<{ nonce: string; expiresAt: Date }> {
  const { nonce, challenge } = await prepareProviderReAuthChallenge(identity, write)
  const issuedAt = Date.now()
  await storeProviderReAuthChallenge(challenge)
  return { nonce, expiresAt: new Date(issuedAt + REAUTH_TTL_SECONDS * 1000) }
}

/**
 * Checks the live session and linked account. The nonce is freshly issued by this server,
 * independent of an SDK's cached identity token. It takes no lock, because completion checks the
 * session and the linked account again under one. Commit before storing the challenge.
 */
export async function prepareProviderReAuthChallenge(
  identity: ProviderReAuthIdentity,
  query: QueryExecutor,
): Promise<PreparedProviderReAuthChallenge> {
  await assertReadableAccountSession(
    identity.userId,
    { sid: identity.sessionId, did: identity.deviceId },
    query,
    false,
  )
  const providerUserId = await readLinkedProviderReAuthSubject(
    identity.userId,
    identity.provider,
    query,
  )
  const nonce = randomBytes(32).toString('base64url')
  const expectedNonce =
    identity.provider === 'apple' ? createHash('sha256').update(nonce).digest('hex') : nonce
  return {
    nonce,
    challenge: {
      ...identity,
      providerUserId,
      nonceHash: hashProviderReAuthNonce(identity.flowId, expectedNonce),
    },
  }
}

/** Completion needs the stored challenge and rechecks the session and linked account in SQL. */
export async function storeProviderReAuthChallenge(
  challenge: ProviderReAuthChallenge,
): Promise<void> {
  const stored = await sessionValkeyClient.set(challengeKey(challenge), JSON.stringify(challenge), {
    conditionalSet: 'onlyIfDoesNotExist',
    expiry: { type: TimeUnit.Seconds, count: REAUTH_TTL_SECONDS },
  })
  if (!stored) throw createHttpError(409, 'Provider reauthentication already started')
}

export async function readProviderReAuthChallenge(
  identity: ProviderReAuthIdentity,
): Promise<ProviderReAuthChallenge> {
  const value = await sessionValkeyClient.get(challengeKey(identity))
  return assertChallenge(identity, value as string | null)
}

export async function consumeProviderReAuthChallenge(
  identity: ProviderReAuthIdentity,
): Promise<ProviderReAuthChallenge> {
  const value = await getAndDelete(challengeKey(identity), { client: sessionValkeyClient })
  return assertChallenge(identity, value)
}

/** Granting a proof needs the user lock around this read: it serializes disconnect and link changes. */
export async function readLinkedProviderReAuthSubject(
  currentUserId: string,
  provider: OAuthProvider,
  query: QueryExecutor,
): Promise<string> {
  const config = providerTableConfigs[provider]
  const { rows } = await query<{ provider_user_id: string }>(
    `/* readLinkedProviderReAuthSubject */ SELECT ${config.providerUserIdColumn} AS provider_user_id
     FROM ${config.table} WHERE user_id = $1`,
    [currentUserId],
  )
  if (!rows[0]) throw createHttpError(422, 'Provider account is not linked to this user')
  return rows[0].provider_user_id
}

function challengeKey(identity: ProviderReAuthIdentity): string {
  return `oauth-provider-reauth:${identity.userId}:${identity.sessionId}:${identity.deviceId}:${identity.provider}:${identity.flowId}`
}

function assertChallenge(
  identity: ProviderReAuthIdentity,
  value: string | null,
): ProviderReAuthChallenge {
  if (!value) {
    throw createHttpError(401, 'Provider reauthentication expired or already used', {
      code: MFA_REAUTH_REQUIRED,
    })
  }
  const context = JSON.parse(value) as ProviderReAuthChallenge
  if (
    context.userId !== identity.userId ||
    context.sessionId !== identity.sessionId ||
    context.deviceId !== identity.deviceId ||
    context.provider !== identity.provider ||
    context.flowId !== identity.flowId
  ) {
    throw createHttpError(401, 'Provider reauthentication belongs to another session')
  }
  return context
}
