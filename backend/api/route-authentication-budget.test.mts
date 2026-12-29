import { sessionValkeyClient } from '@data-stores/valkey/clients'
import { getValidSessionKey } from '@data-stores/valkey/session-validity'
import { updateDisplayPreferences } from '@services/identity-verification'
import { createTestUser, setUserVerificationFields } from '@voucha/test-helpers'
import { measureRequest } from '@voucha/test-helpers/api/request-query-profile'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  assertSerialBudget,
  checkBudget,
  clearInvalidationMarkers,
} from '@voucha/test-helpers/api/statement-actor'
import { settleCacheFills } from '@voucha/test-helpers/settle-cache-fills'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { caches } from '../services/entity-cache/caches.mts'

vi.hoisted(() => vi.resetModules())

// The handler runs no statement of its own, so every statement counted here is authentication.
const path = '/api/v1/my/identity-verification'
const route = `GET ${path}`
const staffRoles = ['moderator', 'developer', 'investor'] as const

describe.each([
  { persona: 'member', administrator: false, extraRoles: [] },
  { persona: 'moderator, developer and investor', administrator: false, extraRoles: staffRoles },
  { persona: 'administrator with MFA', administrator: true, extraRoles: staffRoles },
])('$persona authentication statements', ({ administrator, extraRoles }) => {
  beforeEach(assertSerialBudget)

  async function signInWarm() {
    const user = await createTestUser({ administrator, extraRoles: [...extraRoles] })
    await setUserVerificationFields(user.id, { verificationStatus: 'verified' })
    await clearInvalidationMarkers(
      user.username ? [user.id, user.username.toLowerCase()] : [user.id],
    )
    const agent = createRequest()
    if (administrator) await agent.authenticateAsMfa(user)
    else await agent.authenticateAs(user)
    await settleCacheFills(() => agent.get(path).expect(200))
    expect(await caches.users_private.get(user.id)).toBeTruthy()
    expect(await sessionValkeyClient.get(getValidSessionKey(agent.sid))).toBeTruthy()
    async function measure(isVerifiedBadgeVisible: boolean) {
      return measureRequest(async id => {
        const response = await agent.get(path).set('x-test-profile', id).expect(200)
        expect(response.body.is_verified_badge_visible).toBe(isVerifiedBadgeVisible)
      })
    }
    return { user, agent, measure }
  }

  it.each([0, 5])(
    'preserves cold and warm budgets with %i seconds left on the cached session',
    async seconds => {
      const { user, agent } = await signInWarm()
      const key = getValidSessionKey(agent.sid)
      expect(await sessionValkeyClient.expire(key, seconds)).toBe(true)
      await checkBudget({ id: user.id, agent }, route, { cold: 1, warm: 0 }, async id =>
        agent.get(path).set('x-test-profile', id).expect(200),
      )
      expect(await sessionValkeyClient.ttl(key)).toBeGreaterThan(5)
    },
  )

  it('runs no statement on a warm request', async () => {
    const { measure } = await signInWarm()
    expect(await measure(true)).toEqual({
      route,
      authentication: 0,
      statements: 0,
      annotations: [],
      issued: [],
    })
  })

  it('runs one user lookup on each request inside the window after a user write', async () => {
    const { user, measure } = await signInWarm()
    await updateDisplayPreferences(user.id, { is_verified_badge_visible: false })
    // The write blocks cache refills, so the second request pays the same lookup. The profiler
    // files a user lookup under `authentication` only after a primary session check, and the
    // session here is still cached, so the lookup appears under `statements`.
    const lookup = {
      route,
      authentication: 0,
      statements: 1,
      annotations: ['getPrivateUserByAny'],
      issued: [expect.stringContaining('/* getPrivateUserByAny */')],
    }
    expect(await measure(false)).toEqual(lookup)
    expect(await measure(false)).toEqual(lookup)
  })
})
