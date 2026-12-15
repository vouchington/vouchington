import { createHistoryRetentionWindow } from '@voucha/test-helpers/history-retention-seeds'
import { rejectQuery } from '@voucha/test-helpers/injected-failures'
import { interceptPostgresTransactionsForTest } from '@voucha/test-helpers/injected-postgres-transactions'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { runDataRetentionCleanup } from './cleanup.mts'

function runPhases(purgeBatches = 1) {
  const { base, ...range } = createHistoryRetentionWindow(10)
  return runDataRetentionCleanup(
    { batchSize: 1, maxBatches: 1 },
    {
      families: ['softDeletedUsers', 'histories', 'paymentLedgers'],
      softDeletedUsers: { userIds: [], maxBatches: purgeBatches },
      paymentLedgers: { recordIds: [] },
      histories: {
        kinds: ['dynamic_configuration_revisions', 'membership_lineage_bindings'],
        ...range,
        now: new Date(Date.UTC(base.getUTCFullYear() + 8, 0, 1)),
      },
    },
  )
}

function observePhases(ledgerFailure?: Error) {
  const historyFailure = new Error('configuration scan failed')
  const recordPhase = vi.fn<(phase: string) => void>()
  onTestFinished(
    interceptPostgresTransactionsForTest(transaction => {
      const withHistoryFailure = rejectQuery(
        transaction,
        statement => {
          if (!statement.includes('listRawConfigHistoryCandidates')) return false
          recordPhase('history')
          return true
        },
        historyFailure,
      )
      return rejectQuery(
        withHistoryFailure,
        statement => {
          if (statement.includes('listRawMembershipLineageBindingCandidates'))
            recordPhase('bindings')
          if (!statement.includes('selectExpiredStripeEventLedgerPage')) return false
          recordPhase('ledger')
          return ledgerFailure !== undefined
        },
        ledgerFailure ?? 'unexpected ledger failure',
      )
    }),
  )
  return { phases: () => recordPhase.mock.calls.map(([phase]) => phase), historyFailure }
}

describe('daily retention phase isolation', () => {
  it('runs ledger retirement and then binding cleanup despite a configuration history failure', async () => {
    const { phases, historyFailure } = observePhases()
    await expect(runPhases()).rejects.toMatchObject({ cause: historyFailure })
    expect(phases()).toEqual(['history', 'ledger', 'bindings'])
  })

  it('reports both failures and skips bindings when ledger retirement fails', async () => {
    const ledgerFailure = new Error('ledger scan failed')
    const { phases, historyFailure } = observePhases(ledgerFailure)
    await expect(runPhases()).rejects.toMatchObject({
      name: 'AggregateError',
      errors: [{ cause: historyFailure }, ledgerFailure],
    })
    expect(phases()).toEqual(['history', 'ledger'])
  })

  it('stops before ledger retirement and binding cleanup when account purge fails', async () => {
    const { phases } = observePhases()
    await expect(runPhases(0)).rejects.toThrow('maxBatches must be a positive integer')
    expect(phases()).toEqual([])
  })
})
