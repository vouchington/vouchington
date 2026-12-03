import assert from 'node:assert/strict'
import { beginTransaction, write } from '@data-stores/psql'
import { runWithCapturedQueries } from '@data-stores/psql/query-capture'
import { dispatchDueRefundReconciliations } from '@services/memberships/refund-reconciliation/dispatcher'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import {
  readMembershipRefundDispatchState,
  seedMembershipRefundDispatch,
} from '../seed-data/membership-refund-dispatch.mts'
import { withRolledBackCapture } from './rollback-capture.mts'

const pageSize = 100
const operation = 'dispatchDueRefundReconciliations'
const scenario = 'membership-refund-reconciliation-dispatch-at-default'

export async function runMembershipRefundDispatchScenario(): Promise<void> {
  try {
    await using transaction = await beginTransaction()
    const fixture = await seedMembershipRefundDispatch(transaction)
    registerScenarioContract(scenario, {
      seededRows: {
        membership_operations: fixture.ids.length,
        membership_operation_execution_work_items: fixture.workRows,
      },
      expectations: [
        { kind: 'queryBinds', token: 'LIMIT' },
        { kind: 'noSeqScan', relation: 'membership_operations' },
        { kind: 'noSeqScan', relation: 'membership_operation_execution_work_items' },
        {
          kind: 'usesIndexes',
          indexes: ['idx_membership_operation_execution_work_items__dispatch_due'],
        },
        { kind: 'maxProcessedRows', relation: 'membership_operations', max: 1250 },
        {
          kind: 'maxProcessedRows',
          relation: 'membership_operation_execution_work_items',
          max: 2200,
        },
        { kind: 'maxInputRows', nodeType: 'Sort', max: 100 },
      ],
    })
    await runAndCapture(
      scenario,
      () =>
        withRolledBackCapture(transaction, async () => {
          const expectedIds = fixture.eligibleIds.slice(0, pageSize).toSorted()
          const expectedIdSet = new Set(expectedIds)
          const leases = new Map<string, string>()
          const { result: before } = await runWithCapturedQueries(() =>
            readMembershipRefundDispatchState(transaction, fixture.ids),
          )
          const { dispatches, next } = await dispatchDueRefundReconciliations(
            undefined,
            undefined,
            {
              query: transaction,
            },
          )
          const { result: after } = await runWithCapturedQueries(() =>
            readMembershipRefundDispatchState(transaction, fixture.ids),
          )
          assert.deepEqual(
            after.map(row => row.id),
            before.map(row => row.id),
          )
          assert.deepEqual(
            after
              .filter((row, index) => row.lease_token !== before[index]!.lease_token)
              .map(row => row.id),
            expectedIds,
          )
          for (const [index, found] of after.entries()) {
            const row = before[index]!
            if (!expectedIdSet.has(row.id)) {
              assert.deepEqual(found, row)
              continue
            }
            assert.ok(found.lease_token)
            assert.ok(found.leased_at)
            assert.ok(found.lease_expires_at)
            leases.set(row.id, found.lease_token)
            assert.deepEqual(found, {
              ...row,
              failed_at: null,
              failure_message: null,
              reconciliation_attempt_ordinal: row.reconciliation_attempt_ordinal + 1,
              lease_token: found.lease_token,
              leased_at: found.leased_at,
              lease_expires_at: found.lease_expires_at,
              lease_duration_seconds: 300,
              attempt_count: row.attempt_count! + 1,
            })
          }
          assert.equal(new Set(leases.values()).size, pageSize)
          assert.deepEqual(
            dispatches.toSorted((left, right) => left.id.localeCompare(right.id)),
            expectedIds.map(id => ({ id, leaseToken: leases.get(id) })),
          )
          assert.equal(next?.operationId, fixture.eligibleIds[pageSize - 1])
        }),
      undefined,
      operation,
      { exactCapturedNames: [operation], useWallClock: true, transaction },
    )
  } finally {
    await write(
      '/* analyzeAfterMembershipRefundDispatch */ ANALYZE membership_operations, membership_operation_execution_work_items',
    )
  }
}
