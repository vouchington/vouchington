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
import {
  seedGlobalTransparency,
  seedConfigHistory,
  seedGlobalModeratorRanking,
} from '@voucha/test-helpers/api/statement-global'
import type { ModeratorWorkloadMetrics } from '@services/moderation-analytics/types'
import { createTestPreservationHold } from '@voucha/test-helpers/entities/user-legal-preservation-holds'
import {
  insertTestModeratorAction,
  deleteTestModeratorActions,
} from '@voucha/test-helpers/entities/moderator-actions'
import { expectSeededPage } from '@voucha/test-helpers/api/statement-pages'
import { beforeEach, beforeAll, onTestFinished, describe, it, expect, vi } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { useCopyrightSwitches } from '@voucha/test-helpers/services/copyright-notices/launch-switches'
import { contentPaths } from '@voucha/test-helpers/api/statement-content'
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
import { useFeatureFlags } from '@voucha/test-helpers/feature-flags'
import staff from './statement-staff.json' with { type: 'json' }
import administrator from './statement-administrator.json' with { type: 'json' }

function expectResultIds(body: unknown, ids: readonly string[]) {
  expect(body).toMatchObject({ results: ids.map(id => ({ id })) })
}

function expectModeratorWorkload(
  { moderators, users }: ModeratorWorkloadMetrics,
  rankedIds: readonly string[],
) {
  expect(moderators.map(moderator => moderator.actor_user_id)).toEqual(rankedIds)
  expect(Object.keys(users).toSorted()).toEqual(rankedIds)
  for (const [id, user] of Object.entries(users)) expect(user).toMatchObject({ id })
}

type ModlogFixture = { id: string; actorId: string }

function expectModlog(body: unknown, { id, actorId }: ModlogFixture) {
  // budget-owned: Modlog filters by the fixture actor ID.
  expect(body).toMatchObject({
    results: [{ id }],
    moderator_actions: { [id]: { actor_user_id: actorId } },
    users: { [actorId]: { id: actorId } },
  })
}

vi.hoisted(() => vi.resetModules())

// Both personas read the same public content. Keep the users, follows, moderation
// state and authentication separate, and measure cold and warm requests for each.
let sharedContent: ReturnType<typeof contentPaths> | undefined

describe.each([
  { persona: 'moderator, developer and investor', admin: false, inventory: staff },
  { persona: 'administrator with MFA', admin: true, inventory: administrator },
])('$persona GET statement budgets', ({ admin, inventory }) => {
  useFeatureFlags('moderationTransparency', 'moderationQueueClaims')
  // Budgets measure every copyright route with its launch switch on.
  useCopyrightSwitches('euRedress', 'staydownMatching', 'trustedFlaggerPriority')
  const report = staffReportPage()
  const agent = createRequest()
  let penaltyId: string
  let matchingImageId: string
  let actorId: string
  let user: Awaited<ReturnType<typeof createTestUser>>
  let fixtures: Awaited<ReturnType<typeof requestPaths>>
  let paths: Record<string, string>
  let content: Awaited<ReturnType<typeof contentPaths>>
  beforeAll(async () => {
    sharedContent ??= contentPaths()
    content = await sharedContent
  })
  beforeAll(async () => {
    user = await createTestUser({
      administrator: admin,
      extraRoles: ['moderator', 'developer', 'investor'],
    })
    actorId = user.id
    fixtures = await requestPaths(user, content)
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
    await prepareStatementActor(agent)
  })
  beforeAll(async () => {
    await seedStaffReports(actorId, report.ids)
  })
  beforeAll(seedStatementNeighbors)
  beforeEach(assertSerialBudget)
  it('accounts for every registered GET', () => {
    expect(validatedStatementRoutes(inventory)).toEqual(
      listRegisteredRoutes().filter(route => route.startsWith('GET ')),
    )
  })
  const cases = statementCases(inventory).flatMap(({ route, budget }) => {
    const primary = { route, budget, name: route, url: undefined }
    if (route !== 'GET /api/v1/reports') return [primary]
    // Severity pagination also checks the anchor's current sort keys.
    return [
      primary,
      {
        route,
        budget: { cold: 8, warm: 7 },
        name: `${route} with default severity sort`,
        url: report.defaultUrl,
      },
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
    const rankedIds =
      template === '/api/v1/admin/moderation-analytics'
        ? await seedGlobalModeratorRanking()
        : undefined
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
    async function get(id: string) {
      const close = registerEmailQueueBudget(url, actorId)
      try {
        const request = agent.get(url)
        request.set('x-test-profile', id)
        const response = await request.expect(expectedGetStatus(route))
        if (template === '/api/v1/reports') {
          expectResultIds(response.body, report.ids)
        } else if (template === '/api/v1/report-integrity/penalties/review-due') {
          expectResultIds(response.body, [penaltyId])
        }
        checkBucket?.(response.body)
        history?.check(response.body)
        if (modlog) expectModlog(response.body, modlog)
        expectSeededPage(template, response.body, { ...fixtures, matchingImageId })
        if (rankedIds) expectModeratorWorkload(response.body.moderator_workload, rankedIds)
      } finally {
        close?.()
      }
    }
    await checkBudget({ id: actorId, agent }, route, budget, get)
  })
})
