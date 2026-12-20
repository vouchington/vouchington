import {
  insertTestModeratorAction,
  deleteTestModeratorActions,
} from '@voucha/test-helpers/entities/moderator-actions'
import { expectSeededPage } from '@voucha/test-helpers/api/statement-pages'
import { beforeAll, onTestFinished, describe, it, expect, vi } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestUser } from '@voucha/test-helpers'
import {
  assertStatementBudget,
  measureRequest,
} from '@voucha/test-helpers/api/request-query-profile'
import { requestPaths } from '@voucha/test-helpers/api/statement-requests'
import { memberPaths } from '@voucha/test-helpers/api/statement-member'
import { casePaths, staffReportPage } from '@voucha/test-helpers/api/statement-cases'
import { queuePaths, registerEmailQueueBudget } from '@voucha/test-helpers/api/statement-queues'
import { staffPaths } from '@voucha/test-helpers/api/statement-staff'
import { listRegisteredRoutes } from '@voucha/test-helpers/api/registered-routes'
import staff from './statement-staff.json' with { type: 'json' }
import administrator from './statement-administrator.json' with { type: 'json' }

function expectReportPage(body: unknown, id: string) {
  expect(body).toMatchObject({ results: [{ id }] })
}

vi.hoisted(() => vi.resetModules())

describe.each([
  { persona: 'moderator, developer and investor', admin: false, inventory: staff },
  { persona: 'administrator with MFA', admin: true, inventory: administrator },
])('$persona GET statement budgets', ({ admin, inventory }) => {
  const report = staffReportPage()
  const agent = createRequest()
  let actorId: string
  let paths: Record<string, string>
  beforeAll(async () => {
    const user = await createTestUser({
      administrator: admin,
      extraRoles: ['moderator', 'developer', 'investor'],
    })
    actorId = user.id
    paths = {
      ...(await requestPaths(user)),
      ...(await memberPaths(user)),
      ...(await casePaths(user, report.id)),
      ...(await queuePaths(user)),
      ...(admin ? await staffPaths(user) : {}),
      '/api/v1/reports': report.url,
      '/api/v1/topics/aliases': '/api/v1/topics/aliases?q=budget',
    }
    if (admin) await agent.authenticateAsMfa(user)
    else await agent.authenticateAs(user)
  })
  it('accounts for every registered GET', () => {
    expect(Object.keys(inventory).toSorted()).toEqual(
      listRegisteredRoutes().filter(route => route.startsWith('GET ')),
    )
  })
  const cases = Object.entries(inventory).flatMap(([route, budget]) => {
    if (typeof budget === 'number') return [{ route, budget }]
    if (!budget.trim()) throw new Error(`Missing exemption for ${route}`)
    return []
  })
  it.each(cases)('$route', async ({ route, budget }) => {
    const template = route.slice(4)
    const url = paths[template] ?? template
    const workload =
      template === '/api/v1/admin/moderation-analytics'
        ? ['moderator_workload', 'moderators', '0', 'actor_user_id']
        : undefined
    if (workload) {
      // Any ranked actor triggers the profile lookup, even if other tests fill the top ten.
      const action = await insertTestModeratorAction({ actorId, actionType: 'approve' })
      onTestFinished(() => deleteTestModeratorActions([action.id]))
    }
    async function get(id?: string) {
      const close = registerEmailQueueBudget(url, actorId)
      try {
        const request = agent.get(url)
        if (id) request.set('x-test-profile', id)
        const response = await request.expect(200)
        if (id && template === '/api/v1/reports') {
          expectReportPage(response.body, report.id)
        }
        if (id) expectSeededPage(template, response.body, workload)
      } finally {
        close?.()
      }
    }
    await get()
    await get()
    const result = await measureRequest(get)
    expect(result.route).toBe(route)
    assertStatementBudget(result, budget)
  })
})
