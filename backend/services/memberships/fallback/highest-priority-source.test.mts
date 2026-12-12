import { randomUUID } from 'node:crypto'
import { beginTransaction } from '@data-stores/psql'
import { runWithCapturedQueries } from '@data-stores/psql/query-capture'
import {
  createTestFamilyMembership,
  createTestSku,
  createTestUser,
  endTestMembershipProjection,
} from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { describe, expect, it, onTestFinished } from 'vitest'
import { membershipWorkConfig } from '../work-limits.mts'
import { getHighestPriorityFallbackSource } from './highest-priority-source.mts'

describe('getHighestPriorityFallbackSource', () => {
  it('matches single-page selection when folding real DB fallback sources across keyset pages', async () => {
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
    const runWithBatchSize = async (batchSize: number) => {
      const restore = overrideDynamicConfigFieldsForTest(membershipWorkConfig, {
        batch_size: batchSize,
      })
      onTestFinished(restore)
      try {
        await using transaction = await beginTransaction()
        const captured = await runWithCapturedQueries(() =>
          getHighestPriorityFallbackSource(user.id, excludedSourceId, transaction),
        )
        return {
          selected: captured.result,
          pageReads: captured.queries.filter(query =>
            query.text.includes('restoreFallbackAfterCurrentAccessEnds: sources'),
          ).length,
        }
      } finally {
        restore()
      }
    }

    const multiPage = await runWithBatchSize(1)
    const singlePage = await runWithBatchSize(100)

    expect(multiPage.pageReads).toBe(3)
    expect(singlePage.pageReads).toBe(1)
    expect(multiPage.selected).toEqual(singlePage.selected)
    expect(multiPage.selected).toMatchObject({
      plan: 'pro',
      source_kind: 'family',
      membership_product_id: proFamilySku.id,
    })
  })
})
