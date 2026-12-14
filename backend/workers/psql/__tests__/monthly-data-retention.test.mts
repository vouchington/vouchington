import { createHash, randomInt, randomUUID } from 'node:crypto'
import { createTestUser, insertTestPost } from '@voucha/test-helpers'
import { insertPostRevisionsForRetention } from '@voucha/test-helpers/content-history-retention'
import { createStripeEvent } from '@voucha/test-helpers/membership-stripe-fixtures'
import {
  paymentLedgerRecordExists,
  removeTerminalStripeWorkForRetention,
} from '@voucha/test-helpers/payment-ledger-retention'
import { seedStripeEventRetentionWork } from '@voucha/test-helpers/payment-operation-retention'
import { cleanupHistoryFixtureIds } from '@voucha/test-helpers/history-retention-cleanup'
import { readRemainingHistoryIds } from '@voucha/test-helpers/history-retention-reads'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { DATA_RETENTION_JOB_NAME } from '@queues/psql/config'
import { psql } from '@queues/psql/queues'
import type { PsqlJob, PsqlRetentionJobData } from '@queues/psql/types'
import { runDataRetentionCleanup } from '@services/data-retention'
import { dataRetentionConfig } from '@services/data-retention/config'
import { getMinUuidv7ForDate } from '../../../modules/utils/ids.mts'
import { describe, expect, it, onTestFinished } from 'vitest'
import processPsql from '../processors.mts'
import { admitsDailyRetentionResults } from '../processors/retention-dispatch.mts'

describe('monthly data retention processor', () => {
  it('excludes monthly and copyright runs from daily result admission', () => {
    expect(
      admitsDailyRetentionResults({ name: DATA_RETENTION_JOB_NAME, data: {} } as PsqlJob),
    ).toBe(true)
    expect(
      admitsDailyRetentionResults({
        name: DATA_RETENTION_JOB_NAME,
        data: { cadence: 'monthly' },
      } as unknown as PsqlJob),
    ).toBe(false)
    expect(
      admitsDailyRetentionResults({
        name: DATA_RETENTION_JOB_NAME,
        data: {
          continuation: {
            runId: 'run-1',
            step: 1,
            activeClassifierSweeps: [],
            activeMembershipFamilies: [],
            activePostModerationKinds: [],
            monthlyRetention: { historyKinds: ['post_revisions'], paymentLedgerFamilies: [] },
          },
        },
      } as unknown as PsqlJob),
    ).toBe(false)
  })

  it('skips long-window histories and payment ledgers on daily cadence while running them on monthly cadence', async () => {
    const year = randomInt(3000, 9000)
    const at = new Date(Date.UTC(year, 0, 1, 0, 0, 0, randomInt(900)))
    const user = await createTestUser()
    const postId = await insertTestPost({
      title: 'Monthly cadence separation',
      slug: `monthly-cadence-${randomUUID()}`,
      markdown: 'Monthly retention test',
      createdById: user.id,
    })
    const revisionId = getMinUuidv7ForDate(at)
    await insertPostRevisionsForRetention(postId, [revisionId])
    onTestFinished(() => cleanupHistoryFixtureIds('post_revisions', [revisionId]))

    const dailyResult = await runDataRetentionCleanup(
      { batchSize: 1, maxBatches: 1 },
      {
        cadence: 'daily',
        families: ['histories'],
        histories: {
          now: new Date(Date.UTC(year + 7, 0, 1)),
          lowerBoundDate: at,
          upperBoundDate: new Date(at.getTime() + 1),
        },
      },
    )
    expect(dailyResult.histories.post_revisions).toEqual({
      scanned: 0,
      changed: 0,
      hasMore: false,
    })
    expect(dailyResult.paymentLedgers).toEqual([])
    expect(await readRemainingHistoryIds('post_revisions', [revisionId])).toEqual([revisionId])

    const expiredAt = new Date(Date.UTC(new Date().getUTCFullYear() - 8, 11, 31, 12))
    const event = createStripeEvent('invoice.paid', { id: randomUUID(), object: 'invoice' })
    const eventId = await seedStripeEventRetentionWork(event, expiredAt, expiredAt)
    await removeTerminalStripeWorkForRetention(eventId)
    onTestFinished(
      overrideDynamicConfigFieldsForTest(dataRetentionConfig, {
        batch_size: 2,
        max_batches_per_run: 1,
      }),
    )

    const monthlyResult = (await processPsql(
      'dataRetentionCleanup',
      { cadence: 'monthly' },
      undefined,
      `monthly-single-${randomUUID()}`,
      {
        retention: {
          histories: {
            kinds: ['post_revisions'],
            now: new Date(Date.UTC(year + 7, 0, 1)),
            lowerBoundDate: at,
            upperBoundDate: new Date(at.getTime() + 1),
          },
          paymentLedgers: {
            families: ['stripe_event'],
            recordIds: [eventId],
          },
        },
      },
    )) as Awaited<ReturnType<typeof runDataRetentionCleanup>>

    expect(monthlyResult.histories.post_revisions).toEqual({
      scanned: 1,
      changed: 1,
      hasMore: false,
    })
    expect(monthlyResult.paymentLedgers).toEqual([
      { family: 'stripe_event', scanned: 1, deleted: 1, hasMore: false },
    ])
    expect(await readRemainingHistoryIds('post_revisions', [revisionId])).toEqual([])
    await expect(paymentLedgerRecordExists('stripe_event', eventId)).resolves.toBe(false)
  })

  it('chains only unfinished monthly families into data-retention-monthly continuations', async () => {
    const year = randomInt(3000, 9000)
    const start = Date.UTC(year, 0, 1, 0, 0, 0, randomInt(900))
    const user = await createTestUser()
    const postId = await insertTestPost({
      title: 'Monthly continuation',
      slug: `monthly-cont-${randomUUID()}`,
      markdown: 'Monthly continuation test',
      createdById: user.id,
    })
    const firstId = getMinUuidv7ForDate(new Date(start + 1))
    const secondId = getMinUuidv7ForDate(new Date(start + 2))
    await insertPostRevisionsForRetention(postId, [firstId, secondId])
    onTestFinished(() => cleanupHistoryFixtureIds('post_revisions', [firstId, secondId]))
    onTestFinished(
      overrideDynamicConfigFieldsForTest(dataRetentionConfig, {
        batch_size: 1,
        max_batches_per_run: 1,
      }),
    )

    const initialJobId = `monthly-retention-${randomUUID()}`
    const runId = createHash('sha256').update(initialJobId).digest('hex')
    const continuationIds = [1, 2].map(step => `data-retention-monthly__${runId}__${step}`)
    onTestFinished(async () => {
      await Promise.all(continuationIds.map(async id => (await psql.getJob(id))?.remove()))
    })

    const options = {
      retention: {
        families: ['histories'] as const,
        histories: {
          kinds: ['post_revisions'] as const,
          now: new Date(Date.UTC(year + 7, 0, 1)),
          lowerBoundDate: new Date(start),
          upperBoundDate: new Date(start + 3),
        },
      },
    }

    const firstResult = (await processPsql(
      'dataRetentionCleanup',
      { cadence: 'monthly' },
      undefined,
      initialJobId,
      options,
    )) as Awaited<ReturnType<typeof runDataRetentionCleanup>>
    expect(firstResult.histories.post_revisions).toEqual({
      scanned: 1,
      changed: 1,
      hasMore: true,
    })

    const firstContinuation = await psql.getJob(continuationIds[0]!)
    expect(firstContinuation?.data).toEqual({
      continuation: {
        runId,
        step: 1,
        activeClassifierSweeps: [],
        activeMembershipFamilies: [],
        activePostModerationKinds: [],
        monthlyRetention: {
          historyKinds: ['post_revisions'],
          paymentLedgerFamilies: [],
        },
      },
    })

    const secondResult = (await processPsql(
      'dataRetentionCleanup',
      firstContinuation?.data as PsqlRetentionJobData,
      undefined,
      firstContinuation!.id,
      options,
    )) as Awaited<ReturnType<typeof runDataRetentionCleanup>>
    expect(secondResult.histories.post_revisions).toEqual({
      scanned: 1,
      changed: 1,
      hasMore: false,
    })
    expect(await psql.getJob(continuationIds[1]!)).toBeNull()
    expect(await readRemainingHistoryIds('post_revisions', [firstId, secondId])).toEqual([])
  })
})
