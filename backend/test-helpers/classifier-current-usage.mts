import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { vi } from 'vitest'
import { spendCapConfig } from '../services/ai-usage/index.mts'
import { overrideDynamicConfigFieldsForTest } from './dynamic-config.mts'
import { classifierClockOwner } from './classifier-retention-clock.mts'

let current: { owner: AbortController; restore?: () => void } | undefined

export function releaseCurrentClassifierUsage() {
  if (!current) return
  const { owner, restore } = current
  current = undefined
  owner.abort()
  if (!restore) return
  vi.useRealTimers()
  restore()
}

/**
 * Runs an end-to-end classifier test near the real clock so PostgreSQL's UUIDv7 run and batch
 * receipts, the billed ledger row, and the report window describe the same period. Spend-cap
 * behavior has its own reserved-day tests; these tests assert billing and replay by owned run ID.
 * The Date-only fake permits deterministic provider latency without changing the test's day.
 */
export async function withCurrentClassifierUsage<T>(
  run: (trackRunId: (runId: string) => void) => Promise<T>,
): Promise<T> {
  return withSeededClassifierUsage(
    async () => undefined,
    (_, trackRunId) => run(trackRunId),
  )
}

export type ClassifierUsageRun<S, T> = (
  fixture: S,
  trackRunId: (runId: string) => void,
  owner: AbortSignal,
) => Promise<T>

export async function withSeededClassifierUsage<S, T>(
  seed: () => Promise<S>,
  run: ClassifierUsageRun<S, T>,
): Promise<T> {
  if (current) throw new Error('Concurrent classifier usage fixtures are unsafe')
  const owner = new AbortController()
  current = { owner }
  const ownedRunIds = new Set<string>()
  try {
    return await classifierClockOwner.run(owner.signal, async () => {
      const fixture = await seed()
      owner.signal.throwIfAborted()
      await spendCapConfig.waitForInitialization()
      owner.signal.throwIfAborted()
      const now = new Date()
      const restore = overrideDynamicConfigFieldsForTest(spendCapConfig, { enabled: false })
      current = { owner, restore }
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(now)
      return run(fixture, runId => ownedRunIds.add(runId), owner.signal)
    })
  } finally {
    if (current?.owner === owner) releaseCurrentClassifierUsage()
    if (ownedRunIds.size > 0) {
      // The classifier run identities and their replay receipts stay intact.
      await write(sql`/* cleanupCurrentClassifierUsage */
        DELETE FROM ai_usage_records
        WHERE classifier_run_identity_id = ANY(${[...ownedRunIds]}::uuid[])
      `)
    }
  }
}
