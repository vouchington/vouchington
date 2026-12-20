import { describe, expect, it } from 'vitest'
import { createTestUser, insertTestUrlHostname } from '@voucha/test-helpers'
import { insertTestReferralProgram } from '@voucha/test-helpers/entities/cards'
import { readStaffActionHistory } from '@voucha/test-helpers/staff-action-history'
import {
  rejectPostgresWriteForTest,
  runBeforePostgresStatementForTest,
} from '@voucha/test-helpers/injected-failures'
import { readStaffEditorialRows } from '@voucha/test-helpers/staff-editorial-history'
import { createCrawler } from './create-crawler.mts'
import { updateCrawler } from './update-crawler.mts'
import { getCrawlerById } from './get.mts'

describe('crawlers staff history', () => {
  it('persists referral program changes under the public field name', async () => {
    const actor = await createTestUser({ administrator: true })
    const hostnameId = await insertTestUrlHostname({
      hostname: `${crypto.randomUUID()}.example.com`,
    })
    const crawler = await createCrawler(actor, { hostname_id: hostnameId, crawler_type: 'fetch' })
    const referralProgramId = await insertTestReferralProgram({ createdById: actor.id })
    expect(
      await updateCrawler(actor, crawler.id, { referral_program_id: referralProgramId }),
    ).toMatchObject({ referral_program_id: referralProgramId })
    expect(await getCrawlerById(crawler.id)).toMatchObject({
      referral_program_id: referralProgramId,
    })
    const rows = await readStaffActionHistory(actor.id)
    expect(rows[1]!.metadata).toMatchObject({
      before: { referral_program_id: null },
      after: { referral_program_id: referralProgramId },
    })
  })
  it('rolls back a stale edit when another referral program wins during validation', async () => {
    const actor = await createTestUser({ administrator: true })
    const hostnameId = await insertTestUrlHostname({
      hostname: `${crypto.randomUUID()}.example.com`,
    })
    const crawler = await createCrawler(actor, {
      hostname_id: hostnameId,
      crawler_type: 'fetch',
      description: 'Original',
    })
    const winner = await insertTestReferralProgram({ createdById: actor.id })
    const requested = await insertTestReferralProgram({ createdById: actor.id })
    const restore = runBeforePostgresStatementForTest(
      '/* validateCrawlerUpdateTopicReference */',
      async () => {
        await updateCrawler(actor, crawler.id, { referral_program_id: winner })
      },
    )
    try {
      await expect(
        updateCrawler(actor, crawler.id, { referral_program_id: requested, description: 'Stale' }),
      ).rejects.toMatchObject({ status: 409 })
    } finally {
      restore()
    }
    expect(await getCrawlerById(crawler.id)).toMatchObject({
      referral_program_id: winner,
      description: 'Original',
    })
  })

  it('records the competing description as before when a referral update validates', async () => {
    const actor = await createTestUser({ administrator: true })
    const hostnameId = await insertTestUrlHostname({
      hostname: `${crypto.randomUUID()}.example.com`,
    })
    const crawler = await createCrawler(actor, {
      hostname_id: hostnameId,
      crawler_type: 'fetch',
      description: 'Original',
    })
    const referralProgramId = await insertTestReferralProgram({ createdById: actor.id })
    const restore = runBeforePostgresStatementForTest(
      '/* validateCrawlerUpdateTopicReference */',
      async () => {
        await updateCrawler(actor, crawler.id, { description: 'Competing' })
      },
    )
    try {
      await updateCrawler(actor, crawler.id, {
        referral_program_id: referralProgramId,
        description: 'Final',
      })
    } finally {
      restore()
    }
    const rows = await readStaffActionHistory(actor.id)
    expect(rows[2]!.metadata).toMatchObject({
      before: { description: 'Competing' },
      after: { description: 'Final', referral_program_id: referralProgramId },
    })
  })

  it('records crawler creation and changed fields', async () => {
    const actor = await createTestUser({ administrator: true })
    const hostnameId = await insertTestUrlHostname({
      hostname: `${crypto.randomUUID()}.example.com`,
    })
    const crawler = await createCrawler(actor, {
      hostname_id: hostnameId,
      crawler_type: 'fetch',
      description: 'Before',
    })
    await updateCrawler(actor, crawler.id, { description: 'After' })
    const rows = await readStaffActionHistory(actor.id)
    expect(rows.map(row => row.action_type)).toEqual(['crawler_create', 'crawler_update'])
    expect(rows[1]!.metadata).toMatchObject({
      before: { description: 'Before' },
      after: { description: 'After' },
    })
  })

  it.each(['create', 'update'] as const)(
    'rolls back crawler %s when history fails',
    async action => {
      const actor = await createTestUser({ administrator: true })
      const hostnameId = await insertTestUrlHostname({
        hostname: `${crypto.randomUUID()}.example.com`,
      })
      const crawler =
        action === 'create'
          ? null
          : await createCrawler(actor, { hostname_id: hostnameId, crawler_type: 'fetch' })
      const before = await readStaffEditorialRows(actor.id)
      const history = await readStaffActionHistory(actor.id)
      const restore = rejectPostgresWriteForTest(
        '/* recordModeratorAction',
        new Error('staff history rejected for test'),
        values => values.some(value => typeof value === 'string' && value.includes(actor.id)),
      )
      try {
        await expect(
          action === 'create'
            ? createCrawler(actor, { hostname_id: hostnameId, crawler_type: 'fetch' })
            : updateCrawler(actor, crawler!.id, { description: 'Changed' }),
        ).rejects.toThrow('staff history rejected')
      } finally {
        restore()
      }
      expect(await readStaffEditorialRows(actor.id)).toEqual(before)
      expect(await readStaffActionHistory(actor.id)).toEqual(history)
    },
  )
})
