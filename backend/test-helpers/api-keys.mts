import { createApiKey, rotateApiKey, generateApiKey } from '../services/api-keys/index.mts'
import { withRecentAuthentication } from '../services/mfa/recent-authentication.mts'
import { createTestUser } from './entities/users.mts'
import { createTestReAuthenticationClaim } from './re-authentication.mts'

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
