import { randomUUID } from 'node:crypto'
import { describe, expect, it, onTestFinished } from 'vitest'
import { useCopyrightOperationalCursorReservation } from '@voucha/test-helpers/copyright-operational-cursor-reservation'
import { readCopyrightOrphanTokenCursor } from '@voucha/test-helpers/copyright-orphan-token-cursor'
import {
  positionCopyrightOperationalCursor,
  readCopyrightOperationalRow,
} from '@voucha/test-helpers/copyright-operational-retention'
import {
  readCopyrightThreadTokenForIntake,
  seedCopyrightThreadTokenAtForTest,
} from '@voucha/test-helpers/copyright-thread-retention'
import { runBeforePostgresStatementForTest } from '@voucha/test-helpers/injected-failures'
import { createRetentionThreadSeedEmail } from '@voucha/test-helpers/services/copyright-notices/retention-parsed-email'
import { buildCopyrightEmailThreadReferenceRows } from './email-thread-references.mts'
import { sweepCopyrightOperationalRetention } from './operational-retention.mts'

describe('copyright orphan thread token retention', () => {
  useCopyrightOperationalCursorReservation()

  it('retains a young orphan token until its UUIDv7 grace passes', async () => {
    const now = new Date()
    const oldId = await seedCopyrightThreadTokenAtForTest({
      createdAt: new Date(now.getTime() - 2 * 60 * 60 * 1000),
    })
    const youngId = await seedCopyrightThreadTokenAtForTest({
      createdAt: new Date(now.getTime() - 30 * 60 * 1000),
    })
    await positionCopyrightOperationalCursor('orphan_email_thread_tokens', oldId, youngId)
    await expect(
      sweepCopyrightOperationalRetention('orphan_email_thread_tokens', {
        now,
        retentionDays: 0,
        batchSize: 10,
        maxBatches: 1,
        recordIds: [oldId, youngId],
      }),
    ).resolves.toMatchObject({ scanned: 2, deleted: 1 })
    expect(await readCopyrightOperationalRow('email_thread_tokens', oldId)).toBe(false)
    expect(await readCopyrightOperationalRow('email_thread_tokens', youngId)).toBe(true)
  })

  it.each([
    { phase: 'advances', finishes: false },
    { phase: 'finishes', finishes: true },
  ])(
    'preserves cursor progress when a second run $phase after the first scans',
    async ({ finishes }) => {
      const now = new Date()
      const firstId = await seedCopyrightThreadTokenAtForTest({
        createdAt: new Date(now.getTime() - 3 * 60 * 60 * 1000),
      })
      const secondId = await seedCopyrightThreadTokenAtForTest({
        createdAt: new Date(now.getTime() - 2 * 60 * 60 * 1000),
      })
      const options = { now, retentionDays: 0, batchSize: 1, recordIds: [firstId, secondId] }
      if (finishes) {
        await sweepCopyrightOperationalRetention('orphan_email_thread_tokens', {
          ...options,
          maxBatches: 1,
          recordIds: [],
        })
      } else {
        await positionCopyrightOperationalCursor('orphan_email_thread_tokens', firstId, secondId)
      }
      const initialCursor = await readCopyrightOrphanTokenCursor()
      const restore = runBeforePostgresStatementForTest(
        '/* advanceCopyrightOperationalRetentionCursor */',
        async () => {
          await expect(
            sweepCopyrightOperationalRetention('orphan_email_thread_tokens', {
              ...options,
              maxBatches: finishes ? 3 : 2,
            }),
          ).resolves.toEqual({ scanned: 2, deleted: 2, hasMore: !finishes })
        },
      )
      onTestFinished(restore)

      const stale = await sweepCopyrightOperationalRetention('orphan_email_thread_tokens', {
        ...options,
        maxBatches: 1,
      })
      const cursor = await readCopyrightOrphanTokenCursor()
      expect(cursor.cursor_record_id).toBe(finishes ? null : secondId)
      expect(cursor.sweep_upper_bound_record_id).toBe(
        finishes ? null : initialCursor.sweep_upper_bound_record_id,
      )
      expect(stale).toEqual({ scanned: 0, deleted: 0, hasMore: false })
      expect(await readCopyrightOperationalRow('email_thread_tokens', firstId)).toBe(false)
      expect(await readCopyrightOperationalRow('email_thread_tokens', secondId)).toBe(false)
    },
  )

  it('retains a token referenced by ingestion after the candidate scan', async () => {
    const now = new Date()
    const messageId = `token-${randomUUID()}@example.test`
    const [reference] = buildCopyrightEmailThreadReferenceRows({
      messageId,
      inReplyTo: [],
      references: [],
    })
    const tokenId = await seedCopyrightThreadTokenAtForTest({
      createdAt: new Date(now.getTime() - 2 * 60 * 60 * 1000),
      lookupDigest: reference!.lookup_digest,
    })
    await positionCopyrightOperationalCursor('orphan_email_thread_tokens', tokenId)
    const restore = runBeforePostgresStatementForTest(
      '/* deleteOrphanCopyrightEmailThreadTokens */',
      async () => {
        const intake = await createRetentionThreadSeedEmail('token-after-scan', { messageId })
        expect(await readCopyrightThreadTokenForIntake(intake.id, 'message_id')).toMatchObject({
          id: tokenId,
        })
      },
    )
    onTestFinished(restore)

    await expect(
      sweepCopyrightOperationalRetention('orphan_email_thread_tokens', {
        now,
        retentionDays: 0,
        batchSize: 1,
        maxBatches: 1,
        recordIds: [tokenId],
      }),
    ).resolves.toEqual({ scanned: 1, deleted: 0, hasMore: true })
    expect(await readCopyrightOperationalRow('email_thread_tokens', tokenId)).toBe(true)
  })

  it.each(['23001', '40P01'])(
    'ends the run with its committed cursor when token deletion loses a %s race',
    async code => {
      const now = new Date()
      const firstId = await seedCopyrightThreadTokenAtForTest({
        createdAt: new Date(now.getTime() - 3 * 60 * 60 * 1000),
      })
      const secondId = await seedCopyrightThreadTokenAtForTest({
        createdAt: new Date(now.getTime() - 2 * 60 * 60 * 1000),
      })
      await positionCopyrightOperationalCursor('orphan_email_thread_tokens', firstId, secondId)
      const options = {
        now,
        retentionDays: 0,
        batchSize: 1,
        maxBatches: 1,
        recordIds: [firstId, secondId],
      }
      expect(
        await sweepCopyrightOperationalRetention('orphan_email_thread_tokens', options),
      ).toEqual({ scanned: 1, deleted: 1, hasMore: true })
      const cursor = await readCopyrightOrphanTokenCursor()
      const failure = Object.assign(new Error('concurrent token reference'), {
        code,
        constraint: 'fk_copyright_notice_email_thread_references__token',
      })
      let reachedDelete = false
      const restore = runBeforePostgresStatementForTest(
        '/* deleteOrphanCopyrightEmailThreadTokens */',
        async () => {
          reachedDelete = true
          throw failure
        },
      )
      onTestFinished(restore)
      try {
        expect(
          await sweepCopyrightOperationalRetention('orphan_email_thread_tokens', options),
        ).toEqual({ scanned: 0, deleted: 0, hasMore: false })
      } finally {
        restore()
      }
      expect(reachedDelete).toBe(true)
      expect(await readCopyrightOrphanTokenCursor()).toEqual(cursor)
      expect(await readCopyrightOperationalRow('email_thread_tokens', firstId)).toBe(false)
      expect(await readCopyrightOperationalRow('email_thread_tokens', secondId)).toBe(true)
    },
  )

  it('surfaces an unrelated FK error without advancing the token cursor', async () => {
    const now = new Date()
    const tokenId = await seedCopyrightThreadTokenAtForTest({
      createdAt: new Date(now.getTime() - 2 * 60 * 60 * 1000),
    })
    await positionCopyrightOperationalCursor('orphan_email_thread_tokens', tokenId)
    const cursor = await readCopyrightOrphanTokenCursor()
    const failure = Object.assign(new Error('unrelated FK failure'), {
      code: '23503',
      constraint: 'fk_unrelated',
    })
    const restore = runBeforePostgresStatementForTest(
      '/* deleteOrphanCopyrightEmailThreadTokens */',
      async () => {
        throw failure
      },
    )
    onTestFinished(restore)
    try {
      await expect(
        sweepCopyrightOperationalRetention('orphan_email_thread_tokens', {
          now,
          retentionDays: 0,
          batchSize: 1,
          maxBatches: 1,
          recordIds: [tokenId],
        }),
      ).rejects.toBe(failure)
    } finally {
      restore()
    }
    expect(await readCopyrightOrphanTokenCursor()).toEqual(cursor)
    expect(await readCopyrightOperationalRow('email_thread_tokens', tokenId)).toBe(true)
  })
})
