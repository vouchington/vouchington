import {
  seedGlobalTransparency,
  seedConfigHistory,
} from '@voucha/test-helpers/api/statement-global'
import type { ModeratorWorkloadMetrics } from '@services/moderation-analytics/types'
import { createTestPreservationHold } from '@voucha/test-helpers/entities/user-legal-preservation-holds'
import { caches } from '@services/entity-cache/caches'
import {
  allowStatementActorCacheFill,
  expectWarmStatementActor,
} from '@voucha/test-helpers/api/statement-actor'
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
import {
  casePaths,
  seedStaffReports,
  staffReportPage,
} from '@voucha/test-helpers/api/statement-cases'
import {
  penaltyReviewPath,
  queuePaths,
  registerEmailQueueBudget,
} from '@voucha/test-helpers/api/statement-queues'
import { staffPaths, aiCostsPath } from '@voucha/test-helpers/api/statement-staff'
import { listRegisteredRoutes } from '@voucha/test-helpers/api/registered-routes'
import staff from './statement-staff.json' with { type: 'json' }
import administrator from './statement-administrator.json' with { type: 'json' }

function expectResultIds(body: unknown, ids: readonly string[]) {
  expect(body).toMatchObject({ results: ids.map(id => ({ id })) })
}

function expectModeratorWorkload({ moderators, users }: ModeratorWorkloadMetrics) {
  expect(moderators.length).toBeGreaterThan(0)
  for (const { actor_user_id } of moderators) {
    expect(users[actor_user_id]).toMatchObject({ id: actor_user_id })
  }
  return moderators.map(moderator => moderator.actor_user_id)
}

type ModlogFixture = { id: string; actorId: string }

function expectModlog(body: unknown, { id, actorId }: ModlogFixture) {
  expect(body).toMatchObject({
    results: [{ id }],
    moderator_actions: { [id]: { actor_user_id: actorId } },
    users: { [actorId]: { id: actorId } },
  })
}

vi.hoisted(() => vi.resetModules())

describe.each([
  { persona: 'moderator, developer and investor', admin: false, inventory: staff },
  { persona: 'administrator with MFA', admin: true, inventory: administrator },
])('$persona GET statement budgets', ({ admin, inventory }) => {
  const report = staffReportPage()
  const agent = createRequest()
  let penaltyId: string
  let matchingImageId: string
  let actorId: string
  let user: Awaited<ReturnType<typeof createTestUser>>
  let categoryRelationId: string
  let paths: Record<string, string>
  beforeAll(async () => {
    user = await createTestUser({
      administrator: admin,
      extraRoles: ['moderator', 'developer', 'investor'],
    })
    actorId = user.id
    const fixtures = await requestPaths(user)
    categoryRelationId = fixtures.categoryRelationId
    paths = fixtures.paths
  })
  beforeAll(async () => {
    const [personal, moderation] = await Promise.all([
      memberPaths(user),
      casePaths(user, report.anchor),
    ])
    paths = { ...paths, ...personal, ...moderation.paths }
    penaltyId = moderation.penaltyId
    matchingImageId = moderation.matchingImageId
  })
  beforeAll(async () => {
    paths = {
      ...paths,
      ...(await queuePaths(user)),
      ...(admin ? await staffPaths(user) : {}),
      '/api/v1/reports': report.url,
    }
    if (admin) {
      paths['/api/v1/report-integrity/penalties/review-due'] = await penaltyReviewPath(penaltyId)
      await agent.authenticateAsMfa(user)
    } else await agent.authenticateAs(user)
    await allowStatementActorCacheFill(actorId)
    await agent.get('/api/v1/auth/me').expect(200)
  })
  beforeAll(async () => {
    await seedStaffReports(actorId, report.ids)
  })
  it('accounts for every registered GET', () => {
    expect(Object.keys(inventory).toSorted()).toEqual(
      listRegisteredRoutes().filter(route => route.startsWith('GET ')),
    )
  })
  const cases = Object.entries(inventory).flatMap(([route, budget]) => {
    if (typeof budget !== 'number') {
      if (!budget.trim()) throw new Error(`Missing exemption for ${route}`)
      return []
    }
    const primary = { route, budget, name: route, url: undefined }
    if (route !== 'GET /api/v1/reports') return [primary]
    // Severity pagination also checks the anchor's current sort keys.
    return [
      primary,
      { route, budget: 7, name: `${route} with default severity sort`, url: report.defaultUrl },
    ]
  })
  it.each(cases)('$name', async ({ route, budget, url: override }) => {
    const template = route.slice(4)
    const checkBucket =
      template === '/api/v1/moderation-transparency' ? await seedGlobalTransparency() : undefined
    const history =
      template === '/api/v1/dynamic-config/namespaces/:namespace/history'
        ? await seedConfigHistory()
        : undefined
    let url = history?.url ?? override ?? paths[template] ?? template
    if (template === '/api/v1/admin/ai-costs') url = await aiCostsPath(actorId)
    if (template === '/api/v1/users/:userId/preservation-hold') {
      const account = await createTestUser()
      await createTestPreservationHold(account.id, actorId, 'Budget fixture')
      url = `/api/v1/users/${account.id}/preservation-hold`
    }
    const workload = template === '/api/v1/admin/moderation-analytics'
    let modlog: ModlogFixture | undefined
    if (template === '/api/v1/admin/modlog') {
      const moderator = await createTestUser()
      const action = await insertTestModeratorAction({
        actorId: moderator.id,
        actionType: 'approve',
      })
      onTestFinished(() => deleteTestModeratorActions([action.id]))
      modlog = { id: action.id, actorId: moderator.id }
      url = `${template}?actor_user_id=${moderator.id}`
    }
    if (workload) {
      // Keep the global leaderboard populated even when no other tests have run.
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
          expectResultIds(response.body, report.ids)
        } else if (id && template === '/api/v1/report-integrity/penalties/review-due') {
          expectResultIds(response.body, [penaltyId])
        }
        if (id) {
          checkBucket?.(response.body)
          history?.check(response.body)
        }
        if (id && modlog) expectModlog(response.body, modlog)
        if (id) expectSeededPage(template, response.body, { categoryRelationId, matchingImageId })
        return workload ? expectModeratorWorkload(response.body.moderator_workload) : []
      } finally {
        close?.()
      }
    }
    await get()
    const rankedActorIds = await get()
    await expectWarmStatementActor(actorId)
    // Other actors can fill the leaderboard and displace the owned approval.
    if (workload) await caches.users_public.delete(...rankedActorIds)
    if (modlog) await caches.users_public.delete(modlog.actorId)
    const result = await measureRequest(get)
    expect(result.route).toBe(route)
    assertStatementBudget(result, budget)
  })
})
