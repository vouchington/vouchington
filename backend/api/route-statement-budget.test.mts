import { assertSerialBudget, checkBudget } from '@voucha/test-helpers/api/statement-actor'
import { expectSeededPage } from '@voucha/test-helpers/api/statement-pages'
import { requestPaths } from '@voucha/test-helpers/api/statement-requests'
import anonymous from './statement-anonymous.json' with { type: 'json' }
import { beforeEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { PUBLIC_ROUTES, listRegisteredRoutes } from '@voucha/test-helpers/api/registered-routes'

vi.hoisted(() => vi.resetModules())

let categoryRelationId: string
let paths: Record<string, string>
describe('anonymous GET statement budgets', () => {
  beforeAll(async () => {
    const fixtures = await requestPaths()
    paths = fixtures.paths
    categoryRelationId = fixtures.categoryRelationId
  })
  const routes = listRegisteredRoutes().filter(route => route.startsWith('GET '))
  const known = new Set(Object.values(PUBLIC_ROUTES).flat())

  const publicGets = routes.filter(route => known.has(route))
  beforeEach(assertSerialBudget)
  it('covers every registered public GET exactly once', () => {
    expect(Object.keys(anonymous).toSorted()).toEqual(publicGets)
  })
  // Zero means no PostgreSQL statements. Identify the direct reads for every other budget.
  const cases = Object.entries(anonymous).flatMap(([route, budget]) => {
    if ('exempt' in budget) {
      if (!budget.exempt.trim()) throw new Error(`Missing exemption for ${route}`)
      return []
    }
    if (budget.warm && !('reason' in budget && budget.reason.trim()))
      throw new Error(`Missing reason for ${route}`)
    return [{ route, budget }]
  })
  it.each(cases)('$route', async ({ route, budget }) => {
    const template = route.slice(4)
    const url = paths[template] ?? template
    const agent = createRequest()
    await checkBudget(undefined, route, budget, async id =>
      agent
        .get(url)
        .set('x-test-profile', id)
        .expect(200)
        .expect(response => expectSeededPage(template, response.body, { categoryRelationId })),
    )
  })
})
