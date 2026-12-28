import { seedStatementNeighbors } from '@voucha/test-helpers/api/statement-neighbors'
import {
  expectedGetStatus,
  validatedStatementRoutes,
  anonymousStatementCases,
} from '@voucha/test-helpers/api/statement-inventory'
import { assertSerialBudget, checkBudget } from '@voucha/test-helpers/api/statement-actor'
import { expectSeededPage } from '@voucha/test-helpers/api/statement-pages'
import { requestPaths } from '@voucha/test-helpers/api/statement-requests'
import anonymous from './statement-anonymous.json' with { type: 'json' }
import { beforeEach, beforeAll, describe, it, expect, vi } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { PUBLIC_ROUTES, listRegisteredRoutes } from '@voucha/test-helpers/api/registered-routes'

vi.hoisted(() => vi.resetModules())

describe('anonymous GET inventory', () => {
  it.each([
    [{}, 'HTTP cache policy'],
    [{ httpCache: 'bypass' }, 'cache exception reason'],
    [{ httpCache: 'conditional' }, 'cache exception reason'],
    [{ httpCache: 'public', workerBypass: ' ' }, 'Worker bypass reason'],
    [{ httpCache: 'public', warm: 1 }, 'warm SQL reason'],
  ] as const)('rejects %j without a valid %s', (override, message) => {
    const entry = { cold: 1, warm: 0, isolation: { owned: 'Fixture id' }, ...override }
    expect(() => anonymousStatementCases({ 'GET /new': entry })).toThrow(message)
  })
})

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
  const cases = anonymousStatementCases(anonymous)
  beforeAll(seedStatementNeighbors)
  beforeEach(assertSerialBudget)
  it('covers every registered public GET exactly once', () => {
    expect(validatedStatementRoutes(anonymous)).toEqual(publicGets)
  })
  it.each(cases)('$route', async ({ route, budget, httpCache }) => {
    const template = route.slice(4)
    const url = paths[template] ?? template
    const agent = createRequest()
    await checkBudget(undefined, route, budget, async id =>
      agent
        .get(url)
        .set('x-test-profile', id)
        .expect(expectedGetStatus(route))
        .expect(response => {
          const headers = response.headers
          // Conditional routes use the public fixture here. Route tests exercise private variants.
          const policy = httpCache === 'bypass' ? /^(?:private, )?no-store$/ : /^public$/
          expect(headers['cache-control']).toMatch(policy)
          if (httpCache === 'bypass') return
          expect(headers['set-cookie']).toBeUndefined()
          const vary = headers.vary
            ?.toLowerCase()
            .split(',')
            .map((token: string) => token.trim())
            .filter((token: string) => token !== 'accept-encoding')
          expect(new Set(vary)).toEqual(new Set(['cookie', 'authorization']))
        })
        .expect(response => expectSeededPage(template, response.body, fixtures)),
    )
  })
})
