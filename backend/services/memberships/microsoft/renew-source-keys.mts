import { createHash } from 'node:crypto'
import { write } from '@data-stores/psql'
import { decryptSecret, encryptSecret } from '@modules/token-secrets'
import sql from 'sql-template-strings'
import { renewStoreKey } from './configured-client.mts'
import { MicrosoftStoreResponseError } from './response-error.mts'
import {
  recoveryWindow,
  type MicrosoftStoreSourceRecoveryContext as Context,
} from './source-recovery-context.mts'
import {
  validateMicrosoftStoreIdKeyClaims,
  type MicrosoftStoreIdKeyKind,
} from './store-id-key-claims.mts'

const RENEWAL_WINDOW_MS = 10 * 86_400_000

export async function renewSourceKeys(context: Context): Promise<void> {
  if (
    Math.min(context.collectionsExpiresAt.getTime(), context.purchaseExpiresAt.getTime()) >
    Date.now() + RENEWAL_WINDOW_MS
  )
    return
  const collections = await renew(context, 'collections')
  if (!collections) return
  const purchase = await renew(context, 'purchase')
  if (!purchase) return
  await write(
    sql`/* replaceMicrosoftStoreKeys */
    UPDATE membership_microsoft_store_credentials
    SET collections_key_lookup_sha256 = ${collections.digest}, encrypted_collections_key = ${collections.encrypted},
        collections_issued_at = ${collections.issuedAt}, collections_expires_at = ${collections.expiresAt},
        purchase_key_lookup_sha256 = ${purchase.digest}, encrypted_purchase_key = ${purchase.encrypted},
        purchase_issued_at = ${purchase.issuedAt}, purchase_expires_at = ${purchase.expiresAt},
        rejected_key_lookup_sha256 = NULL
    WHERE user_id = ${context.userId} AND membership_provider_context_id = ${context.providerContextId}
      AND collections_key_lookup_sha256 = ${context.collectionsKeyLookupSha256}
      AND purchase_key_lookup_sha256 = ${context.purchaseKeyLookupSha256}
      AND rejected_key_lookup_sha256 IS DISTINCT FROM collections_key_lookup_sha256
      AND rejected_key_lookup_sha256 IS DISTINCT FROM purchase_key_lookup_sha256
      AND collections_issued_at <= ${collections.issuedAt} AND purchase_issued_at <= ${purchase.issuedAt}
      AND collections_expires_at < ${collections.expiresAt} AND purchase_expires_at < ${purchase.expiresAt}
      AND EXISTS (
        SELECT 1 FROM membership_sources source
        JOIN membership_source_states state ON state.membership_source_id = source.id
        WHERE source.id = ${context.sourceId} AND source.user_id = ${context.userId}`
      .append(recoveryWindow())
      .append(sql`)`),
  )
}

async function renew(context: Context, kind: MicrosoftStoreIdKeyKind) {
  const collections = kind === 'collections'
  const oldDigest = collections
    ? context.collectionsKeyLookupSha256
    : context.purchaseKeyLookupSha256
  const ciphertext = collections ? context.encryptedCollectionsKey : context.encryptedPurchaseKey
  const prefix = `membership-microsoft-store-${kind}:`
  const key = decryptSecret(ciphertext.toString(), prefix + oldDigest)
  try {
    const renewed = await renewStoreKey(kind, key)
    const claims = validateMicrosoftStoreIdKeyClaims({
      ...renewed,
      kind,
      userId: context.publisherUserId,
    })
    if (!claims) throw new Error('Invalid renewed Microsoft Store key claims')
    const digest = createHash('sha256').update(renewed.key).digest('hex')
    const encrypted = Buffer.from(encryptSecret(renewed.key, prefix + digest))
    return { digest, encrypted, ...claims }
  } catch (err) {
    if (!(err instanceof MicrosoftStoreResponseError && err.invalidStoreIdKey)) throw err
    await write(sql`/* rejectMicrosoftStoreKey */
      UPDATE membership_microsoft_store_credentials SET rejected_key_lookup_sha256 = ${oldDigest}
      WHERE user_id = ${context.userId} AND membership_provider_context_id = ${context.providerContextId}
        AND collections_key_lookup_sha256 = ${context.collectionsKeyLookupSha256}
        AND purchase_key_lookup_sha256 = ${context.purchaseKeyLookupSha256}`)
    return null
  }
}
