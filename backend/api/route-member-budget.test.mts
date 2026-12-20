import {
  allowStatementActorCacheFill,
  expectWarmStatementActor,
} from '@voucha/test-helpers/api/statement-actor'
import { seedGlobalTransparency } from '@voucha/test-helpers/api/statement-global'
import { expectSeededPage } from '@voucha/test-helpers/api/statement-pages'
import { beforeAll, describe, it, expect, vi } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  assertStatementBudget,
  measureRequest,
} from '@voucha/test-helpers/api/request-query-profile'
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
    await agent.authenticateAs(user)
    await allowStatementActorCacheFill(user.id)
    await agent.get('/api/v1/auth/me').expect(200)
  })
  it('accounts for every registered GET', () => {
    expect(Object.keys(member).toSorted()).toEqual(
      listRegisteredRoutes().filter(route => route.startsWith('GET ')),
    )
  })
  const cases = Object.entries(member).flatMap(([route, budget]) => {
    if (typeof budget === 'number') return [{ route, budget }]
    if (!budget.trim()) throw new Error(`Missing exemption for ${route}`)
    return []
  })
  it.each(cases)('$route', async ({ route, budget }) => {
    const template = route.slice(4)
    const checkBucket =
      template === '/api/v1/moderation-transparency' ? await seedGlobalTransparency() : undefined
    const url = paths[template] ?? template
    await agent.get(url).expect(200)
    await agent.get(url).expect(200)
    await expectWarmStatementActor(user.id)
    const result = await measureRequest(async id =>
      agent
        .get(url)
        .set('x-test-profile', id)
        .expect(200)
        .expect(response => {
          checkBucket?.(response.body)
        })
        .expect(response => expectSeededPage(template, response.body, { categoryRelationId })),
    )
    expect(result.route).toBe(route)
    assertStatementBudget(result, budget)
  })
})
