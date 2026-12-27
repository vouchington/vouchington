import { seedStatementNeighbors } from '@voucha/test-helpers/api/statement-neighbors'
import {
  expectedGetStatus,
  validatedStatementRoutes,
  statementCases,
} from '@voucha/test-helpers/api/statement-inventory'
import { assertSerialBudget, checkBudget } from '@voucha/test-helpers/api/statement-actor'
import { expectSeededPage } from '@voucha/test-helpers/api/statement-pages'
import { requestPaths } from '@voucha/test-helpers/api/statement-requests'
import anonymous from './statement-anonymous.json' with { type: 'json' }
import { beforeEach, beforeAll, describe, it, expect, vi } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { PUBLIC_ROUTES, listRegisteredRoutes } from '@voucha/test-helpers/api/registered-routes'

vi.hoisted(() => vi.resetModules())

let fixtures: Awaited<ReturnType<typeof requestPaths>>
let paths: Record<string, string>
describe('anonymous GET statement budgets', () => {
  beforeAll(async () => {
    fixtures = await requestPaths()
    paths = fixtures.paths
  })
  const routes = listRegisteredRoutes().filter(route => route.startsWith('GET '))
  const known = new Set(Object.values(PUBLIC_ROUTES).flat())

  const publicGets = routes.filter(route => known.has(route))
  const cases = statementCases(anonymous)
  beforeAll(seedStatementNeighbors)
  beforeEach(assertSerialBudget)
  it('covers every registered public GET exactly once', () => {
    expect(validatedStatementRoutes(anonymous)).toEqual(publicGets)
    for (const { route, budget, reason } of cases)
      if (budget.warm && !reason?.trim()) throw new Error(`Missing reason for ${route}`)
  })
  it.each(cases)('$route', async ({ route, budget }) => {
    const template = route.slice(4)
    const url = paths[template] ?? template
    const agent = createRequest()
    await checkBudget(undefined, route, budget, async id =>
      agent
        .get(url)
        .set('x-test-profile', id)
        .expect(expectedGetStatus(route))
        .expect(response => expectSeededPage(template, response.body, fixtures)),
    )
  })
})
