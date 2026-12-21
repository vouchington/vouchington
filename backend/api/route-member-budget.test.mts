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
import member from './statement-member.json' with { type: 'json' }

vi.hoisted(() => vi.resetModules())

describe('member GET statement budgets', () => {
  const agent = createRequest()
  // Signed-in routes submit only business statements against the inventory.
  // The request profiler reports the observed authentication prefix separately.
  let user: Awaited<ReturnType<typeof createTestUser>>
  let categoryRelationId: string
  let paths: Record<string, string>
  beforeAll(async () => {
    user = await createTestUser()
    const fixtures = await requestPaths(user)
    categoryRelationId = fixtures.categoryRelationId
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
  beforeEach(assertSerialBudget)
  it('accounts for every registered GET', () => {
    expect(Object.keys(member).toSorted()).toEqual(
      listRegisteredRoutes().filter(route => route.startsWith('GET ')),
    )
  })
  const cases = Object.entries(member).flatMap(([route, budget]) => {
    if (typeof budget !== 'string') return [{ route, budget }]
    if (!budget.trim()) throw new Error(`Missing exemption for ${route}`)
    return []
  })
  it.each(cases)('$route', async ({ route, budget }) => {
    const template = route.slice(4)
    const checkBucket =
      template === '/api/v1/moderation-transparency' ? await seedGlobalTransparency() : undefined
    const url = paths[template] ?? template
    await checkBudget(user.id, route, budget, async id =>
      agent
        .get(url)
        .set('x-test-profile', id)
        .expect(200)
        .expect(response => {
          checkBucket?.(response.body)
        })
        .expect(response => expectSeededPage(template, response.body, { categoryRelationId })),
    )
  })
})
