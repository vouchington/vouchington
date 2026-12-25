import { read, write } from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'
import sql from 'sql-template-strings'
import { generateRsaSha256KeyPair } from '@modules/http-signatures'
import { getActorKeyId } from '@modules/activitypub-uris'
import { encryptSecret, decryptSecret } from '@modules/token-secrets'

export interface ActorKeyPairRow {
  user_id: string
  key_id: string
  public_key_pem: string
  private_key_ciphertext: string
  created_at: Date
  updated_at: Date
}

function actorKeySecretPurpose(userId: string): string {
  return `ap:actor-key:${userId}`
}

type PostgresError = {
  code?: string
  constraint?: string
}

function isKeyIdUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const pgError = error as PostgresError
  return pgError.code === '23505' && pgError.constraint === 'idx_activitypub_actor_keys__key_id'
}

async function getActorKeyPairRow(
  userId: string,
  options?: QueryOptions,
): Promise<ActorKeyPairRow | null> {
  const { rows } = await read<ActorKeyPairRow>(
    sql`/* getActorKeyPairRow */
    SELECT user_id, key_id, public_key_pem, private_key_ciphertext, created_at, updated_at
    FROM activitypub_actor_keys
    WHERE user_id = ${userId}
    LIMIT 1
  `,
    options,
  )
  return rows[0] ?? null
}

export async function getOrCreateActorKeyPair(userId: string): Promise<ActorKeyPairRow> {
  const stored = await getActorKeyPairRow(userId)
  if (stored) return stored

  // Concurrent misses can collide on the separate key_id index, which the
  // user_id conflict handler does not cover.
  const { publicKeyPem, privateKeyPem } = generateRsaSha256KeyPair()
  const keyId = getActorKeyId(userId)
  const privateKeyCiphertext = encryptSecret(privateKeyPem, actorKeySecretPurpose(userId))

  try {
    const { rows } = await write<ActorKeyPairRow>(sql`/* getOrCreateActorKeyPair */
      INSERT INTO activitypub_actor_keys (user_id, key_id, public_key_pem, private_key_ciphertext)
      VALUES (${userId}, ${keyId}, ${publicKeyPem}, ${privateKeyCiphertext})
      ON CONFLICT (user_id) DO UPDATE
        SET user_id = activitypub_actor_keys.user_id
      RETURNING user_id, key_id, public_key_pem, private_key_ciphertext, created_at, updated_at
    `)
    return rows[0]
  } catch (err) {
    if (isKeyIdUniqueViolation(err)) {
      // The winner has just committed, so a lagging replica could miss it.
      const existing = await getActorKeyPairRow(userId, { readOnly: false })
      if (existing) return existing
    }
    throw err
  }
}

// Returns the decrypted PEM-encoded private key for signing outbound requests (Phase C4). Throws
// if the user has no actor keypair yet — callers needing lazy creation should call
// getOrCreateActorKeyPair instead.
export async function getActorPrivateKeyPem(userId: string): Promise<string | null> {
  const { rows } = await read(sql`/* getActorPrivateKeyPem */
    SELECT private_key_ciphertext
    FROM activitypub_actor_keys
    WHERE user_id = ${userId}
    LIMIT 1
  `)
  const row = rows[0] as { private_key_ciphertext: string } | undefined
  if (!row) return null
  return decryptSecret(row.private_key_ciphertext, actorKeySecretPurpose(userId))
}
