import { createApiKey, rotateApiKey, generateApiKey } from '../services/api-keys/index.mts'
import {
  withRecentAuthentication,
  type ReAuthenticationClaim,
} from '../services/mfa/recent-authentication.mts'
import { createTestUser } from './entities/users.mts'
import { createTestAccountChangeActor, createTestAccountChangeProof } from './account-change.mts'

/** A real session and unused proof for the member, as the API keys page would present them. */
export async function createTestReAuthenticationClaim(
  userId: string,
): Promise<ReAuthenticationClaim & { reAuthToken: string }> {
  const { session } = await createTestAccountChangeActor(userId)
  const reAuthToken = await createTestAccountChangeProof(userId, session)
  return { userId, session, reAuthToken }
}

export async function createTestApiKey(
  userId: string,
  ...key: Parameters<typeof createApiKey> extends [unknown, ...infer Rest] ? Rest : never
) {
  return createApiKey(await createTestReAuthenticationClaim(userId), ...key)
}

export async function rotateTestApiKey(userId: string, id: string) {
  return rotateApiKey(await createTestReAuthenticationClaim(userId), id)
}

export async function generateTestApiKey(type: Parameters<typeof generateApiKey>[1]) {
  const user = await createTestUser()
  return withRecentAuthentication(
    await createTestReAuthenticationClaim(user.id),
    async authentication => generateApiKey(authentication, type),
  )
}
