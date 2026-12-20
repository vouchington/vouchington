import { beforeAll, describe, expect, it, vi } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { PUBLIC_ROUTES, listRegisteredRoutes } from '@voucha/test-helpers/api/registered-routes'

// With isolate: false, earlier files can register test-only routes on the app. Clear the module
// cache after the shared setup installs its mocks and before the server helper loads the API.
vi.hoisted(() => vi.resetModules())

// Deny-list: every registered route must answer an anonymous request with 401 unless it is named
// below with the reason an anonymous caller may reach it. Route handlers carry no auth metadata
// (each one calls `requireAuth` or a sibling itself), so the only way to see whether a handler
// authenticates is to send it a request. A route added without authentication answers something
// other than 401 and fails here until it is fixed or declared public with a reason.
//
// HEAD is skipped: the router derives it from GET, so it answers whatever GET does.

const PARAM_VALUE = '019e0000-0000-7000-8000-000000000001'
const BATCH_SIZE = 25
type RouteMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

type RouteSweep = { route: string; status: number }

function sendAnonymously(route: string) {
  const [method, template] = route.split(' ') as [RouteMethod, string]
  const url = template.replaceAll(/:[A-Za-z0-9_]+/g, PARAM_VALUE).replaceAll('*', 'x')
  const agent = createRequest()
  switch (method) {
    case 'GET':
      return agent.get(url)
    case 'DELETE':
      return agent.delete(url)
    case 'POST':
      return agent.post(url).send({})
    case 'PUT':
      return agent.put(url).send({})
    case 'PATCH':
      return agent.patch(url).send({})
    default:
      throw new Error(`Unhandled route method: ${route}`)
  }
}

describe('route authentication', () => {
  const routes = listRegisteredRoutes()
  const publicRoutes = new Set(Object.values(PUBLIC_ROUTES).flat())
  const statuses = new Map<string, number>()

  beforeAll(async () => {
    for (let start = 0; start < routes.length; start += BATCH_SIZE) {
      const batch = routes.slice(start, start + BATCH_SIZE)
      const results = await Promise.all(
        batch.map(async (route): Promise<RouteSweep> => ({
          route,
          status: (await sendAnonymously(route)).status,
        })),
      )
      for (const { route, status } of results) statuses.set(route, status)
    }
  })

  // On failure: add authentication to the route, or declare it in PUBLIC_ROUTES with the reason an
  // anonymous caller may reach it.
  it('answers 401 to an anonymous request on every route not declared public', () => {
    const reachable = routes
      .filter(route => !publicRoutes.has(route) && statuses.get(route) !== 401)
      .map(route => `${route} answered ${statuses.get(route)}`)
    expect(reachable).toEqual([])
  })

  it('declares only registered routes as public', () => {
    const registered = new Set(routes)
    expect([...publicRoutes].filter(route => !registered.has(route))).toEqual([])
  })

  // On failure: the route now authenticates, so remove it from PUBLIC_ROUTES.
  it('does not declare a route public once it answers an anonymous request with 401', () => {
    const stale = [...publicRoutes].filter(route => statuses.get(route) === 401)
    expect(stale).toEqual([])
  })
})
