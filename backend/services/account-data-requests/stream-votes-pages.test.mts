import { beforeAll, describe, expect, it, vi } from 'vitest'
import { createTestUser } from '@voucha/test-helpers/entities/users'
import {
  createTestVotesExportFixture,
  type ExpectedVote,
} from '@voucha/test-helpers/entities/votes-export'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { withTrackedPostgresCheckouts } from '@voucha/test-helpers/postgres-checkouts'
import { streamVotes } from './stream.mts'
import { dataRequestConfig } from './work-limits.mts'

describe('votes export pages', () => {
  let voterId: string
  /** Every vote of `voterId`, in the order votes.csv lists them. */
  let expected: ExpectedVote[]

  beforeAll(async () => {
    ;({ voterId, expected } = await createTestVotesExportFixture())
  })

  async function exportVotes(userId: string, batchSize: number, onRow: () => void = () => {}) {
    const restore = overrideDynamicConfigFieldsForTest(dataRequestConfig, {
      batch_size: batchSize,
    })
    try {
      const rows: Record<string, unknown>[] = []
      for await (const row of streamVotes(userId)) {
        onRow()
        rows.push(row)
      }
      return rows
    } finally {
      restore()
    }
  }

  it('holds no connection at any row and never asks for a second one', async () => {
    await withTrackedPostgresCheckouts(async checkouts => {
      const heldAtRow = vi.fn<(held: number) => void>()
      await exportVotes(voterId, 2, () => heldAtRow(checkouts.held()))
      expect(checkouts.peak()).toBe(1)
      expect(heldAtRow.mock.calls).toEqual(expected.map(() => [0]))
      expect(checkouts.total()).toBeGreaterThan(1)
    })
  })

  it.each([1, 2, 3, 100])('lists every vote once, in order, at batch size %i', async batchSize => {
    await expect(exportVotes(voterId, batchSize)).resolves.toEqual(expected)
  })

  it('is empty for a user who never voted', async () => {
    const user = await createTestUser()
    await expect(exportVotes(user.id, 2)).resolves.toEqual([])
  })
})
