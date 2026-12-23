import { beginTransaction } from '@data-stores/psql'
import { getActiveApiKeyOwnerRole } from '@services/api-keys/lifetime'
import { persistXRefreshedTokens } from '@services/oauth-x/friends-persistence'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture, seedUser } from '../run-support.mts'
import { withRolledBackCapture } from './rollback-capture.mts'

/** Role checks read the active owner by id without a user-lifecycle fence. */
export async function runLockScopeDomainScenarios(): Promise<void> {
  registerScenarioContract('api-key-active-owner-role', {
    allowEmptyResult: true,
    expectations: [
      { kind: 'maxProcessedRows', relation: 'users', max: 2 },
      { kind: 'maxProcessedRows', relation: 'user_roles', max: 4 },
    ],
  })
  await runAndCapture(
    'api-key-active-owner-role',
    async () => {
      await using transaction = await beginTransaction()
      await getActiveApiKeyOwnerRole(transaction, seedUser.id)
      await transaction.commit()
    },
    undefined,
    'getActiveApiKeyOwnerRole',
  )
  await captureXRefresh()
}

async function captureXRefresh(): Promise<void> {
  await using transaction = await beginTransaction()
  const xId = `explain-lock-scope-${crypto.randomUUID()}`
  await transaction(
    `/* seedExplainXRefreshOwner */ INSERT INTO x_accounts (user_id, x_user_id, x_user_data, access_token_ciphertext)
     VALUES ($1::uuid, $2, '{}'::jsonb, 'explain-ciphertext')`,
    [seedUser.id, xId],
  )
  registerScenarioContract('x-refresh-active-owner', {
    allowEmptyResult: true,
    expectations: [
      { kind: 'maxProcessedRows', relation: 'users', max: 2 },
      { kind: 'maxProcessedRows', relation: 'x_accounts', max: 2 },
    ],
  })
  await runAndCapture(
    'x-refresh-active-owner',
    () =>
      withRolledBackCapture(transaction, () =>
        persistXRefreshedTokens(
          xId,
          seedUser.id,
          {
            accessTokenCiphertext: 'explain-ciphertext',
            refreshTokenCiphertext: null,
            accessTokenExpiresAt: null,
          },
          { accessToken: 'explain-refresh', refreshToken: null, expiresAt: null },
          { query: transaction },
        ),
      ),
    undefined,
    'updateXTokens',
    { transaction },
  )
}
