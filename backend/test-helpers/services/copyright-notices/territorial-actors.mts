import type { PrivateUser } from '../../../services/users/types.mts'
import { createRequest } from '../../api/server.mts'
import { createTestUser } from '../../entities/users.mts'
import { createTerritorialUsers, type TerritorialUsers } from './territorial-routes.mts'

type TestAgent = ReturnType<typeof createRequest>

async function agentFor(user: PrivateUser): Promise<TestAgent> {
  const agent = createRequest()
  await agent.authenticateAs(user)
  return agent
}

export async function createTerritorialMemberRequest(user?: PrivateUser): Promise<TestAgent> {
  return agentFor(user ?? (await createTestUser()))
}

export type TerritorialActors = TerritorialUsers & {
  anonymousRequest: TestAgent
  claimantRequest: TestAgent
  strangerRequest: TestAgent
  staffRequest: TestAgent
  administratorRequest: TestAgent
}

/** The territorial users, each with an authenticated API test client. Vitest only: importing this
 * starts the shared API test server, which a Playwright runner must never host. */
export async function createTerritorialActors(): Promise<TerritorialActors> {
  const users = await createTerritorialUsers()
  // Sign in one at a time for the same reason createTerritorialUsers creates one at a time.
  const claimantRequest = await agentFor(users.claimant)
  const strangerRequest = await agentFor(users.stranger)
  const staffRequest = await agentFor(users.staff)
  const administratorRequest = await agentFor(users.administrator)
  return {
    ...users,
    anonymousRequest: createRequest(),
    claimantRequest,
    strangerRequest,
    staffRequest,
    administratorRequest,
  }
}
