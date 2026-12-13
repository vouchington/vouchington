import { encryptSecret, decryptSecret } from '@modules/token-secrets'
import { checkpointEvalJob, type EvalJob } from './job-store.mts'
import { beginTransaction, write, type QueryExecutor } from '@data-stores/psql'
import assert from 'http-assert'
import { getEvalConfig } from './config.mts'

export const personalModels = {
  anthropic: 'claude-haiku-5-5',
  openai: 'gpt-6-luna',
  gemini: 'gemini-3.5-flash',
} as const
export type PersonalProvider = keyof typeof personalModels
type Identity = { user_id: string; provider: PersonalProvider; id: string }
type Stored = Identity & { ciphertext: Buffer; kek_id: string }

function enabled() {
  assert(getEvalConfig().moderatorEnabled, 404, 'Personal eval keys unavailable')
}

function context(row: Identity) {
  return `eval:${row.user_id}:${row.provider}:${row.id}`
}

function seal(row: Identity, key: string) {
  const envelope = encryptSecret(key, context(row))
  return { kek_id: envelope.split(':')[1]!, ciphertext: Buffer.from(envelope) }
}

export async function listPersonalKeys(currentUserId: string) {
  enabled()
  return (
    await write<{ id: string; provider: PersonalProvider; last_four: string }>(
      '/* listPersonalKeys */ SELECT id, provider, last_four FROM eval_provider_keys WHERE user_id=$1 ORDER BY provider LIMIT 3',
      [currentUserId],
    )
  ).rows
}

export async function removePersonalKey(currentUserId: string, id: string) {
  enabled()
  await write('/* removePersonalKey */ DELETE FROM eval_provider_keys WHERE user_id=$1 AND id=$2', [
    currentUserId,
    id,
  ])
}

export async function savePersonalKey(
  currentUserId: string,
  provider: PersonalProvider,
  key: string,
  validate: (provider: PersonalProvider, key: string) => Promise<boolean>,
) {
  enabled()
  assert(
    Object.hasOwn(personalModels, provider) && /^[!-~]{12,512}$/.test(key),
    400,
    'Invalid provider credential',
  )
  const { rows } = await write<{ id: string }>(
    '/* personalKeyIdentity */ SELECT uuidv7() AS id FROM users WHERE id=$1 AND deleted_at IS NULL',
    [currentUserId],
  )
  const identity = rows[0]
  assert(identity, 403, 'User unavailable')
  const encrypted = seal({ user_id: currentUserId, provider, id: identity.id }, key)
  assert(
    await validate(provider, key).catch(() => {
      assert(false, 503, 'Provider validation unavailable')
    }),
    400,
    'Provider credential unavailable',
  )
  // lock-reason: prevents: storing a credential after account deletion; writer: deleteUser.
  await write(
    `/* savePersonalKey */
 INSERT INTO eval_provider_keys(id,user_id,provider,ciphertext,kek_id,last_four)
 SELECT $1,$2,$3,$4,$5,$6 FROM fn_lock_active_user_for_mutation($2)
 ON CONFLICT(user_id,provider) DO UPDATE SET id=excluded.id,ciphertext=excluded.ciphertext,
 kek_id=excluded.kek_id,last_four=excluded.last_four`,
    [identity.id, currentUserId, provider, encrypted.ciphertext, encrypted.kek_id, key.slice(-4)],
  )
  return { id: identity.id, provider, last_four: key.slice(-4) }
}

// Rotation is lazy. A concurrent replacement or deletion must never be undone.
export async function resolvePersonalKey(
  currentUserId: string,
  id: string,
  provider: PersonalProvider,
  query: QueryExecutor = write,
) {
  enabled()
  // lock-reason: prevents: key revocation between resolution and the submission fence; writer: removePersonalKey and savePersonalKey.
  const { rows } = await query<Stored>(
    `/* resolvePersonalKey */
 SELECT id,user_id,provider,ciphertext,kek_id FROM eval_provider_keys
 WHERE user_id=$1 AND id=$2 AND provider=$3 FOR UPDATE`,
    [currentUserId, id, provider],
  )
  const row = rows[0]
  assert(row, 403, 'Eval key unavailable')
  const key = decryptSecret(row.ciphertext.toString(), context(row))
  const next = seal(row, key)
  if (next.kek_id !== row.kek_id) {
    await query(
      `/* rotatePersonalKey */ UPDATE eval_provider_keys SET ciphertext=$1,kek_id=$2
 WHERE id=$3 AND user_id=$4 AND kek_id=$5`,
      [next.ciphertext, next.kek_id, id, currentUserId, row.kek_id],
    )
  }
  return key
}

// Serialize the submission decision with replacement and removal. Never hold a
// database lock over the provider request.
export async function claimPersonalCall(job: EvalJob, id: string, provider: PersonalProvider) {
  await using query = await beginTransaction()
  const key = await resolvePersonalKey(job.requested_by_id, id, provider, query)
  job.progress.phase = 'submitting'
  if (!(await checkpointEvalJob(job, 600, query))) return undefined
  await query.commit()
  return key
}
