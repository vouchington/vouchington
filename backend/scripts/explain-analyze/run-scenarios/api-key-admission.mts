import assert from 'node:assert/strict'
import { v7 } from 'uuid'
import { write } from '@data-stores/psql'
import { createApiKey } from '@services/api-keys/create'
import { rotateApiKey } from '@services/api-keys/rotate'
import { createDeviceAndSessionTokens } from '@services/jwt-session'
import { withActiveAccountSession } from '@services/mfa/active-account-session'
import { createReAuthToken } from '@services/mfa/re-auth'
import { registerScenarioContract } from '../plan-expectations.mts'
import { seedUuid } from '../seed-data/common.mts'
import { runAndCapture, seedUser } from '../run-support.mts'

/** Issuing a key spends a one-use proof, so each call needs its own session and proof. */
async function seedUserClaim() {
  const tokens = await createDeviceAndSessionTokens({
    uid: seedUser.id,
    did: v7(),
    deviceContext: { user_agent: 'explain-analyze' },
  })
  const session = { sid: tokens.sessionToken.payload.sid, did: tokens.deviceToken.payload.did }
  const reAuthToken = await withActiveAccountSession(seedUser.id, session, query =>
    createReAuthToken(seedUser.id, session, query),
  )
  return { userId: seedUser.id, session, reAuthToken }
}

/** Callback effects are asserted, then only the owned credentials are reset for plan replay. */
export async function runApiKeyAdmissionScenarios(): Promise<void> {
  process.env.API_KEY_CHECKSUM_SECRET ??= 'synthetic explain API key checksum secret'
  const noise = await write<{ id: string }>(
    `/* seedApiKeyAdmissionNoise */ INSERT INTO api_keys (user_id, prefix, key_hash, type)
     SELECT $1::uuid, 'explain-noise', sha256(($2 || n)::bytea), 'rss'
     FROM generate_series(1, 2000) n RETURNING id`,
    [seedUuid(19_992, '01'), crypto.randomUUID()],
  )
  const ids: string[] = noise.rows.map(row => row.id)
  await write('/* analyzeApiKeyAdmissionNoise */ ANALYZE api_keys')
  for (const scenario of ['api-key-create-owner-snapshot', 'api-key-rotate-owner-snapshot']) {
    registerScenarioContract(scenario, {
      allowEmptyResult: true,
      expectations: [
        { kind: 'maxProcessedRows', relation: 'users', max: 2 },
        { kind: 'maxProcessedRows', relation: 'api_keys', max: 4 },
      ],
    })
  }
  try {
    let createdId = ''
    await runAndCapture(
      'api-key-create-owner-snapshot',
      async () => {
        const created = await createApiKey(await seedUserClaim(), 'rss', 'Explain owner', [
          'rss:read',
        ])
        createdId = created.apiKey.id
        ids.push(createdId)
        assert.ok(created.rawKey)
      },
      undefined,
      'createApiKey',
      {
        afterCapture: async () => {
          await write('/* resetExplainCreatedApiKey */ DELETE FROM api_keys WHERE id = $1', [
            createdId,
          ])
        },
      },
    )
    const old = await createApiKey(await seedUserClaim(), 'rss', 'Explain rotation', ['rss:read'])
    ids.push(old.apiKey.id)
    let replacementId = ''
    await runAndCapture(
      'api-key-rotate-owner-snapshot',
      async () => {
        const replacement = await rotateApiKey(await seedUserClaim(), old.apiKey.id)
        replacementId = replacement.apiKey.id
        ids.push(replacementId)
        assert.notEqual(replacementId, old.apiKey.id)
      },
      undefined,
      'rotateApiKey',
      {
        afterCapture: async () => {
          await write(
            `/* resetExplainRotationSource */ UPDATE api_keys
          SET replaced_by_api_key_id = NULL, expires_at = $2 WHERE id = $1`,
            [old.apiKey.id, old.apiKey.expires_at],
          )
          await write('/* resetExplainRotationTarget */ DELETE FROM api_keys WHERE id = $1', [
            replacementId,
          ])
        },
      },
    )
  } finally {
    await write(
      '/* cleanupExplainApiKeyAdmission */ DELETE FROM api_keys WHERE id = ANY($1::uuid[])',
      [ids],
    )
    await write(
      '/* cleanupExplainApiKeyIdentities */ DELETE FROM retained_api_key_identities WHERE id = ANY($1::uuid[])',
      [ids],
    )
    await write(
      '/* vacuumExplainApiKeyAdmission */ VACUUM (ANALYZE) api_keys, retained_api_key_identities',
    )
  }
}
