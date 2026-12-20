import { expectSeededPage } from '@voucha/test-helpers/api/statement-pages'
import anonymous from './statement-anonymous.json' with { type: 'json' }
import { topicPaths } from '@voucha/test-helpers/api/statement-topics'
import { contentPaths } from '@voucha/test-helpers/api/statement-content'
import { userPaths } from '@voucha/test-helpers/api/statement-users'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { measureRequest } from '@voucha/test-helpers/api/request-query-profile'
import { PUBLIC_ROUTES, listRegisteredRoutes } from '@voucha/test-helpers/api/registered-routes'

vi.hoisted(() => vi.resetModules())

const paths: Record<string, string> = {
  '/api/v1/curated-aside-items': '/api/v1/curated-aside-items?type=topic',
  '/api/v1/localization': '/api/v1/localization?consumer=web&locales=en&selectors=nav.*',
  '/api/v1/search': '/api/v1/search?q=budget',
  '/api/v1/web-search': '/api/v1/web-search?query=budget',
  '/api/v1/oauth/native-clients/:app': '/api/v1/oauth/native-clients/windows',
}

describe('anonymous GET statement budgets', () => {
  beforeAll(async () => {
    Object.assign(paths, await userPaths(), await contentPaths(), await topicPaths())
  })
  const routes = listRegisteredRoutes().filter(route => route.startsWith('GET '))
  const known = new Set(Object.values(PUBLIC_ROUTES).flat())

  const publicGets = routes.filter(route => known.has(route))
  it('covers every registered public GET exactly once', () => {
    expect(Object.keys(anonymous).toSorted()).toEqual(publicGets)
  })
  // Zero means no PostgreSQL statements. Identify the direct reads for every other budget.
  const cases = Object.entries(anonymous).flatMap(([route, budget]) => {
    if ('exempt' in budget) {
      if (!budget.exempt.trim()) throw new Error(`Missing exemption for ${route}`)
      return []
    }
    if (budget.statements && !('reason' in budget && budget.reason.trim()))
      throw new Error(`Missing reason for ${route}`)
    return [{ route, statements: budget.statements }]
  })
  it.each(cases)('$route', async ({ route, statements }) => {
    const template = route.slice(4)
    const url = paths[template] ?? template
    const agent = createRequest()
    await agent.get(url).expect(200)
    await agent.get(url).expect(200)
    const result = await measureRequest(async id =>
      agent
        .get(url)
        .set('x-test-profile', id)
        .expect(200)
        .expect(response => expectSeededPage(template, response.body)),
    )
    expect(result.route).toBe(route)

    if (result.statements < statements)
      throw new Error(`Regenerate ${route} budget at ${result.statements} statements`)
    expect(result.statements).toBe(statements)
  })
})
