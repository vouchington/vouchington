import { seedStatementNeighbors } from '@voucha/test-helpers/api/statement-neighbors'
import {
  expectedGetStatus,
  validatedStatementRoutes,
  statementCases,
} from '@voucha/test-helpers/api/statement-inventory'
import {
  assertSerialBudget,
  checkBudget,
  createTestUser,
  prepareStatementActor,
} from '@voucha/test-helpers/api/statement-actor'
import { seedGlobalTransparency } from '@voucha/test-helpers/api/statement-global'
import { expectSeededPage } from '@voucha/test-helpers/api/statement-pages'
import { beforeEach, beforeAll, describe, it, expect, vi } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { casePaths } from '@voucha/test-helpers/api/statement-cases'
import { memberPaths } from '@voucha/test-helpers/api/statement-member'
import { requestPaths } from '@voucha/test-helpers/api/statement-requests'
import { listRegisteredRoutes } from '@voucha/test-helpers/api/registered-routes'
import { useFeatureFlags } from '@voucha/test-helpers/feature-flags'
import member from './statement-member.json' with { type: 'json' }

vi.hoisted(() => vi.resetModules())

describe('member GET statement budgets', () => {
  useFeatureFlags('moderationTransparency', 'moderationQueueClaims')
  const agent = createRequest()
  // Signed-in routes submit only business statements against the inventory.
  // The request profiler reports the observed authentication prefix separately.
  let user: Awaited<ReturnType<typeof createTestUser>>
  let fixtures: Awaited<ReturnType<typeof requestPaths>>
  let paths: Record<string, string>
  beforeAll(async () => {
    user = await createTestUser()
    fixtures = await requestPaths(user)
    paths = fixtures.paths
  })
  beforeAll(async () => {
    const [personal, moderation] = await Promise.all([memberPaths(user), casePaths(user)])
    paths = { ...paths, ...personal, ...moderation.paths }
  })
  beforeAll(async () => {
    await agent.authenticateAs(user)
    await prepareStatementActor(agent)
  })
  beforeAll(seedStatementNeighbors)
  beforeEach(assertSerialBudget)
  it('accounts for every registered GET', () => {
    expect(validatedStatementRoutes(member)).toEqual(
      listRegisteredRoutes().filter(route => route.startsWith('GET ')),
    )
  })
  const cases = statementCases(member)
  it.each(cases)('$route', async ({ route, budget }) => {
    const template = route.slice(4)
    const checkBucket =
      template === '/api/v1/moderation-transparency' ? await seedGlobalTransparency() : undefined
    const url = paths[template] ?? template
    await checkBudget({ id: user.id, agent }, route, budget, async id =>
      agent
        .get(url)
        .set('x-test-profile', id)
        .expect(expectedGetStatus(route))
        .expect(response => {
          checkBucket?.(response.body)
        })
        .expect(response => expectSeededPage(template, response.body, fixtures)),
    )
  })
})
