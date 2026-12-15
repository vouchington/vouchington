import { randomUUID } from 'node:crypto'
import { runWithCapturedQueries } from '@data-stores/psql/query-capture'
import {
  beginTransaction,
  createTestFamilyMembership,
  createTestSku,
  createTestUser,
  endTestMembershipProjection,
} from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import sql from 'sql-template-strings'
import { describe, expect, it, onTestFinished } from 'vitest'
import { compareMembershipPlans } from '../plan-ranking.mts'
import type { MembershipPlanSlug } from '../types.mts'
import { membershipWorkConfig } from '../work-limits.mts'
import { getHighestPriorityFallbackSource } from './highest-priority-source.mts'

describe('getHighestPriorityFallbackSource', () => {
  it('orders every plan by descending membership priority in PostgreSQL', async () => {
    await using transaction = await beginTransaction()
    const { rows } = await transaction<{ plan: MembershipPlanSlug }>(sql`
      /* testMembershipPlanOrder */
      SELECT plan FROM unnest(enum_range(NULL::membership_plan_slugs)) AS plans(plan)
      ORDER BY plan DESC
    `)
    const plans = rows.map(row => row.plan)
    expect(plans).toEqual(plans.toSorted((a, b) => compareMembershipPlans(b, a)))
  })

  it('selects the higher plan in one read even with a batch size of one', async () => {
    const user = await createTestUser()
    const [plusFamilySku, proFamilySku] = await Promise.all([
      createTestSku({
        plan: 'plus',
        provider_application_id: `fallback-plus-${randomUUID()}`,
      }),
      createTestSku({
        plan: 'pro',
        provider_application_id: `fallback-pro-${randomUUID()}`,
      }),
    ])
    const plusFamily = await createTestFamilyMembership({
      applicationId: plusFamilySku.provider_application_id,
      expiresAt: new Date('2030-01-01T00:00:00.000Z'),
      membershipProductId: plusFamilySku.id,
      membershipProviderProductId: plusFamilySku.membership_provider_product_id,
      userId: user.id,
    })
    await endTestMembershipProjection(plusFamily.id)
    await createTestFamilyMembership({
      applicationId: proFamilySku.provider_application_id,
      expiresAt: new Date('2030-01-01T00:00:00.000Z'),
      membershipProductId: proFamilySku.id,
      membershipProviderProductId: proFamilySku.membership_provider_product_id,
      userId: user.id,
    })

    const excludedSourceId = '00000000-0000-7000-8000-000000000000'
    onTestFinished(overrideDynamicConfigFieldsForTest(membershipWorkConfig, { batch_size: 1 }))
    await using transaction = await beginTransaction()
    const captured = await runWithCapturedQueries(() =>
      getHighestPriorityFallbackSource(user.id, excludedSourceId, transaction),
    )
    expect(captured.queries).toHaveLength(1)
    expect(captured.result).toMatchObject({
      plan: 'pro',
      source_kind: 'family',
      membership_product_id: proFamilySku.id,
    })
  })
})
