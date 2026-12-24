import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest'
import {
  connectTestOAuthAccount,
  createTestUser,
  insertTestOAuthAccount,
  readTestDatabaseTimestamp,
  setTestOAuthAccountTokens,
} from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { createTestOAuthAccountSweepWindow } from '@voucha/test-helpers/oauth-account-sweep-window'
import { withTrackedPostgresCheckouts } from '@voucha/test-helpers/postgres-checkouts'
import { friendsDispatchConfig } from '@services/friend-recommendations/work-limits'
import { background } from '@queues/background/queues'
import type { FriendsDispatchData } from '@queues/find-your-friends/types'
import { processFriendsProviderDispatch } from './processors.mts'

type BulkJobs = Parameters<typeof background.addBulk>[0]

describe('friend dispatch pages', () => {
  /** `firstId` and `upperId` are eligible. `secondId` has no token, so it is walked but skipped. */
  let window: ReturnType<typeof createTestOAuthAccountSweepWindow>
  let sweepStartedAt: string

  beforeAll(async () => {
    vi.stubEnv(
      'VOUCHA_STORED_SECRET_ENCRYPTION_KEYS',
      'test:raw32:this fake test key is not secret',
    )
    window = createTestOAuthAccountSweepWindow()
    const accounts = [
      { id: window.firstId, hasToken: true },
      { id: window.secondId, hasToken: false },
      { id: window.upperId, hasToken: true },
    ]
    for (const account of accounts) {
      const providerUserId = `dispatch-pages-${randomUUID()}`
      const owner = await createTestUser()
      await insertTestOAuthAccount('github', providerUserId, null, account.id)
      await connectTestOAuthAccount('github', owner.id, providerUserId)
      if (account.hasToken)
        await setTestOAuthAccountTokens('github', providerUserId, {
          accessToken: 'synthetic-access-token',
        })
    }
    sweepStartedAt = await readTestDatabaseTimestamp()
  })

  afterAll(() => vi.unstubAllEnvs())

  /** Runs the sweep over the three accounts, recording each bulk add and saved cursor. */
  async function dispatch(
    limits: { batchSize: number; maxRows: number },
    options: {
      afterId?: string
      onStep?: () => void
      /** Runs before a cursor is saved, with what the run has enqueued and saved so far. */
      save?: (
        data: FriendsDispatchData,
        progress: { enqueued: string[][]; saved: (string | undefined)[] },
      ) => void
    } = {},
  ) {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(friendsDispatchConfig, {
        github_batch_size: limits.batchSize,
        github_max_rows_per_run: limits.maxRows,
      }),
    )
    const enqueued: string[][] = []
    const saved: (string | undefined)[] = []
    const addBulk = background.addBulk
    const spy = vi.spyOn(background, 'addBulk').mockImplementation((async (jobs: BulkJobs) => {
      options.onStep?.()
      enqueued.push(jobs.map(job => (job.data as { githubAccountId: string }).githubAccountId))
      return Reflect.apply(addBulk, background, [jobs])
    }) as typeof addBulk)
    try {
      const result = await processFriendsProviderDispatch(
        'github',
        { sweepStartedAt, upperId: window.upperId, afterId: options.afterId ?? window.afterId },
        async data => {
          options.onStep?.()
          options.save?.(data, { enqueued, saved })
          saved.push(data.afterId)
        },
      )
      return { result, enqueued, saved }
    } finally {
      spy.mockRestore()
    }
  }

  it('holds no connection while it enqueues a batch or saves progress', async () => {
    await withTrackedPostgresCheckouts(async checkouts => {
      const held: number[] = []
      const { result } = await dispatch(
        { batchSize: 1, maxRows: 10 },
        { onStep: () => held.push(checkouts.held()) },
      )
      expect(result).toEqual({ count: 2, hasMore: false })
      // The starting cursor, then an enqueue and a save for each of the two batches.
      expect(held).toEqual([0, 0, 0, 0, 0])
      expect(checkouts.total()).toBeGreaterThan(1)
    })
  })

  it('advances past an ineligible last row and resumes after it', async () => {
    const capped = await dispatch({ batchSize: 2, maxRows: 2 })
    expect(capped.result).toEqual({ count: 1, hasMore: true })
    expect(capped.enqueued).toEqual([[window.firstId]])
    expect(capped.saved).toEqual([window.afterId, window.firstId, window.secondId])

    const resumed = await dispatch({ batchSize: 2, maxRows: 2 }, { afterId: window.secondId })
    expect(resumed.result).toEqual({ count: 1, hasMore: false })
    expect(resumed.enqueued).toEqual([[window.upperId]])
  })

  it('continues once more after a run that ends exactly on its row cap', async () => {
    const full = await dispatch({ batchSize: 2, maxRows: 3 })
    expect(full.result).toEqual({ count: 2, hasMore: true })
    expect(full.saved.at(-1)).toBe(window.upperId)

    const empty = await dispatch({ batchSize: 2, maxRows: 3 }, { afterId: window.upperId })
    expect(empty.result).toEqual({ count: 0, hasMore: false })
    expect(empty.enqueued).toEqual([])
  })

  it('enqueues a batch again when saving its progress failed', async () => {
    let atFailure: { enqueued: string[][]; lastSaved: string | undefined } | undefined
    await expect(
      dispatch(
        { batchSize: 1, maxRows: 10 },
        {
          save: (data, { enqueued, saved }) => {
            if (data.afterId !== window.firstId) return
            atFailure = { enqueued: [...enqueued], lastSaved: saved.at(-1) }
            throw new Error('progress not saved')
          },
        },
      ),
    ).rejects.toThrow('progress not saved')
    expect(atFailure).toEqual({ enqueued: [[window.firstId]], lastSaved: window.afterId })

    const retried = await dispatch({ batchSize: 1, maxRows: 10 }, { afterId: atFailure!.lastSaved })
    expect(retried.enqueued).toEqual([[window.firstId], [window.upperId]])
  })
})
