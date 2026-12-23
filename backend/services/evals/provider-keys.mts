import {
  GEMINI_DECISION_MODEL,
  openRouterDecision,
  openRouterDecisions,
} from '@modules/structured-decisions'
import { encryptSecret, decryptSecret } from '@modules/token-secrets'
import { checkpointEvalJob, type EvalJob } from './job-store.mts'
import { conflictOnSerializationFailure } from '@modules/utils/serialization-conflict'
import { beginTransaction, write, type QueryExecutor } from '@data-stores/psql'
import assert from 'http-assert'
import { getEvalConfig } from './config.mts'

export const personalModels = {
  anthropic: 'claude-haiku-5-5',
  openai: 'gpt-6-luna',
  gemini: 'gemini-3.5-flash',
} as const
export type PersonalProvider = keyof typeof personalModels | 'openrouter'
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

export async function listPersonalKeys(
  currentUserId: string,
  { query = write }: { query?: QueryExecutor } = {},
) {
  return (
    await query<{ id: string; provider: PersonalProvider; last_four: string }>(
      '/* listPersonalKeys */ SELECT id, provider, last_four FROM eval_provider_keys WHERE user_id=$1 ORDER BY provider LIMIT 4',
      [currentUserId],
    )
  ).rows
}

export async function removePersonalKey(currentUserId: string, id: string) {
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
    (provider === 'openrouter' || Object.hasOwn(personalModels, provider)) &&
      /^[!-~]{12,512}$/.test(key),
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
  // lock-reason: prevents: storing a credential after account deletion; writer: deleteOwnAccount and deleteUserAsStaff.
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

// Rewrap at dispatch. The conditional write conflicts with replacement or removal
// and commits with the submission checkpoint, before any provider IO.
export async function resolvePersonalKey(
  currentUserId: string,
  id: string,
  provider: PersonalProvider,
  job?: EvalJob,
) {
  enabled()
  return conflictOnSerializationFailure(async () => {
    await using query = await beginTransaction({ serializable: true })
    const { rows } = await query<Stored>(
      `/* resolvePersonalKey */
 SELECT id,user_id,provider,ciphertext,kek_id FROM eval_provider_keys
 WHERE user_id=$1 AND id=$2 AND provider=$3`,
      [currentUserId, id, provider],
    )
    const row = rows[0]
    assert(row, 403, 'Eval key unavailable')
    const key = decryptSecret(row.ciphertext.toString(), context(row))
    const next = seal(row, key)
    const updated = await query(
      `/* rotatePersonalKey */ UPDATE eval_provider_keys SET ciphertext=$1,kek_id=$2
 WHERE id=$3 AND user_id=$4 AND kek_id=$5`,
      [next.ciphertext, next.kek_id, id, currentUserId, row.kek_id],
    )
    assert(updated.rowCount, 409, 'Eval key unavailable')
    if (job) {
      job.progress.phase = 'submitting'
      if (!(await checkpointEvalJob(job, 600, { query }))) return undefined
    }
    await query.commit()
    return key
  })
}

export function claimPersonalCall(job: EvalJob, id: string, provider: PersonalProvider) {
  return resolvePersonalKey(job.requested_by_id, id, provider, job)
}

export function evalKeyProvider(
  arm: Pick<import('./run-types.mts').Run['arms'][number], 'provider' | 'model'>,
) {
  return openRouterDecision(arm.model) ? 'openrouter' : arm.provider
}

export function usesPersonalTextModel(kind: string | undefined, model: string) {
  return kind === 'topics' || (kind === 'story_choice' && model !== GEMINI_DECISION_MODEL)
}

export function isProductionDecision(kind: string, provider: string, model: string) {
  return (
    (kind === 'classifier' || kind === 'story_choice') &&
    (provider === 'openai' || model === GEMINI_DECISION_MODEL)
  )
}

export function evalSelection(
  kind: string,
  provider: import('./run-types.mts').Run['arms'][number]['provider'],
  model: string,
  key?: PersonalProvider,
) {
  if (kind === 'story_choice' && !usesPersonalTextModel(kind, model)) {
    assert(!key || key === provider, 400, 'Key provider must match the selected prompt version')
    return { provider, model }
  }
  if (kind !== 'classifier') {
    assert(model !== GEMINI_DECISION_MODEL, 400, 'Unsupported grader model')
    assert(key !== 'openrouter' && provider !== 'typesafe', 400, 'Unsupported grader provider')
    return key ? { provider: key, model: personalModels[key] } : { provider, model }
  }
  assert(
    !key || key === 'openrouter' || key === provider,
    400,
    'Key provider must match the selected prompt version',
  )
  assert(provider !== 'anthropic', 400, 'Anthropic does not support Decisions')
  assert(
    provider !== 'gemini' || model === GEMINI_DECISION_MODEL,
    400,
    'Select a Gemini decision prompt',
  )
  if (key === 'openrouter') {
    const entry = openRouterDecisions.find(
      row =>
        row.provider === provider && (provider !== 'typesafe' || row.model === `typesafe/${model}`),
    )
    assert(entry, 400, 'Unsupported OpenRouter decision model')
    return entry
  }
  assert(provider !== 'typesafe', 400, 'Jev requires a personal OpenRouter key')
  return { provider, model }
}
