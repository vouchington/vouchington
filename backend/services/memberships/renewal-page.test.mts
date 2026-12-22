import { randomUUID } from 'node:crypto'
import { describe, expect, it, onTestFinished } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import {
  createPlusSku,
  createObservedRenewingMembership,
} from '@voucha/test-helpers/renewal-notification-fixtures'
import { observePostgresWritesForTest } from '@voucha/test-helpers/observed-postgres-writes'
import { prepareRenewalPriceIncreaseNotifications } from './renewal-notification-prepare.mts'

describe('renewal notice preparation', () => {
  it('prepares one statement per page and repeats pending notices with the same identity', async () => {
    const application = `renewal-page-${randomUUID()}`
    const current = await createPlusSku(500, { provider_application_id: application })
    const increased = await createPlusSku(800, { provider_application_id: application })
    const users = await Promise.all(
      [1, 2, 3].map(async days => {
        const user = await createTestUser()
        const fixture = await createObservedRenewingMembership(
          user.id,
          current,
          increased,
          application,
          new Date(Date.now() + days * 86400000),
          new Date(Date.now() + 40 * 86400000),
        )
        return {
          membership_id: fixture.membership.id,
          user_id: user.id,
          membership_provider_observation_id: fixture.membership_provider_observation_id,
        }
      }),
    )
    const observer = observePostgresWritesForTest('/* prepareRenewalPriceIncreaseNotifications */')
    onTestFinished(() => observer.restore())
    const first = await prepareRenewalPriceIncreaseNotifications(users.slice(0, 1))
    expect(observer.writes).toHaveLength(1)
    const page = await prepareRenewalPriceIncreaseNotifications(users)
    expect(observer.writes).toHaveLength(2)
    expect(page.size).toBe(users.length)
    expect(page.get(users[0]!.membership_id)).toBe(first.get(users[0]!.membership_id))
    expect(await prepareRenewalPriceIncreaseNotifications(users)).toEqual(page)
    expect(observer.writes).toHaveLength(3)
  })
})
