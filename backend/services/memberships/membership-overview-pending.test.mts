import { describe, expect, it, onTestFinished } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import {
  createTestMemberFinancialOperation,
  createTestPendingCancellationOnSameSource,
} from '@voucha/test-helpers/entities/membership-overview-pending'
import { getMembershipPendingState } from './membership-overview-pending.mts'
import { membershipWorkConfig } from './work-limits.mts'

describe('getMembershipPendingState financial operations', () => {
  it('returns only the member pending and failed operations in descending id order up to the page limit', async () => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(membershipWorkConfig, {
        pending_operations_page_size: 2,
      }),
    )
    const [member, other] = await Promise.all([createTestUser(), createTestUser()])

    // Create sequentially so UUIDv7 ordering is deterministic across the member's operations.
    const oldestPending = await createTestMemberFinancialOperation({
      userId: member.id,
      provider: 'stripe',
      kind: 'cancel_source',
      state: 'pending',
    })
    const failedOp = await createTestMemberFinancialOperation({
      userId: member.id,
      provider: 'stripe',
      kind: 'automatic_refund',
      state: 'failed',
    })
    await createTestMemberFinancialOperation({
      userId: member.id,
      provider: 'stripe',
      kind: 'cancel_source',
      state: 'completed',
    })
    const newestPending = await createTestMemberFinancialOperation({
      userId: member.id,
      provider: 'apple_app_store',
      kind: 'cancel_source',
      state: 'pending',
    })
    // Another member's newer pending operation must not leak into this member's overview.
    await createTestMemberFinancialOperation({
      userId: other.id,
      provider: 'stripe',
      kind: 'cancel_source',
      state: 'pending',
    })

    const state = await getMembershipPendingState(member.id)
    expect(state.financial_operations).toEqual([
      { id: newestPending, provider: 'apple_app_store', kind: 'cancel_source', status: 'pending' },
      { id: failedOp, provider: 'stripe', kind: 'automatic_refund', status: 'failed' },
    ])
    expect(state.financial_operations.map(operation => operation.id)).not.toContain(oldestPending)
  })

  it('shows an administrator refund as pending between attempts and drops it once it completes', async () => {
    const member = await createTestUser()
    const operation = { userId: member.id, kind: 'administrator_refund' } as const
    const firstAttempt = await createTestMemberFinancialOperation({
      ...operation,
      state: 'pending',
    })
    const retryScheduled = await createTestMemberFinancialOperation({
      ...operation,
      state: 'failed',
    })
    await createTestMemberFinancialOperation({ ...operation, state: 'completed' })

    const state = await getMembershipPendingState(member.id)
    expect(state.financial_operations).toEqual([
      { id: retryScheduled, provider: 'stripe', kind: 'administrator_refund', status: 'pending' },
      { id: firstAttempt, provider: 'stripe', kind: 'administrator_refund', status: 'pending' },
    ])
  })

  it('merges the newest operations across sources when one source exceeds a page', async () => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(membershipWorkConfig, {
        pending_operations_page_size: 3,
      }),
    )
    const member = await createTestUser()
    const first = await createTestMemberFinancialOperation({ userId: member.id, state: 'pending' })
    const second = await createTestMemberFinancialOperation({
      userId: member.id,
      provider: 'apple_app_store',
      state: 'pending',
    })

    // Insert sequentially so the UUIDv7 order interleaves the two sources.
    await createTestPendingCancellationOnSameSource(first)
    const thirdOnFirst = await createTestPendingCancellationOnSameSource(first)
    const secondOnSecond = await createTestPendingCancellationOnSameSource(second)
    const fourthOnFirst = await createTestPendingCancellationOnSameSource(first)

    const state = await getMembershipPendingState(member.id)
    expect(state.financial_operations.map(operation => operation.id)).toEqual([
      fourthOnFirst,
      secondOnSecond,
      thirdOnFirst,
    ])
  })
})
