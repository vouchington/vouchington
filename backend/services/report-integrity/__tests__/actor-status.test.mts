import { describe, expect, it } from 'vitest'
import { encodeScopedPreciseTimestampCursor } from '@modules/pagination'
import {
  createTestUser,
  insertTestReportAbusePenalty,
  setTestReportAbusePenaltyReviewDueAt,
  softDeleteUser,
} from '@voucha/test-helpers'
import { getReportAbusePenalties, getReportAbusePenaltyByIdFromPrimary } from '../get-penalties.mts'
import { getReportAbusePenaltyReviewsDue, reviewReportAbusePenalty } from '../review-penalty.mts'

function uniqueReviewPrefix(seedId: string) {
  return new Date(946684800000 + Number.parseInt(seedId.slice(-8), 16)).toISOString().slice(0, -1)
}

describe('report abuse penalty actor deletion status', () => {
  it('reports false for named active target, creator, and revoker', async () => {
    const target = await createTestUser()
    const creator = await createTestUser({ administrator: true })
    const revoker = await createTestUser({ administrator: true })
    const penaltyId = await insertTestReportAbusePenalty({
      userId: target.id,
      createdById: creator.id,
      revokedAt: new Date('2026-06-02T12:00:00.000Z'),
      revokedById: revoker.id,
    })

    const expected = {
      id: penaltyId,
      user_username: target.username,
      user_is_deleted: false,
      creator_username: creator.username,
      creator_is_deleted: false,
      revoker_username: revoker.username,
      revoker_is_deleted: false,
    }
    const list = await getReportAbusePenalties({ userId: target.id })
    expect(list.results.find(row => row.id === penaltyId)).toMatchObject(expected)
    expect(await getReportAbusePenaltyByIdFromPrimary(penaltyId)).toMatchObject(expected)
  })

  it('reports false for unnamed active target, creator, and revoker and null when absent', async () => {
    const target = await createTestUser({ noUsername: true })
    const creator = await createTestUser({ noUsername: true, administrator: true })
    const revoker = await createTestUser({ noUsername: true, administrator: true })
    const withActorsId = await insertTestReportAbusePenalty({
      userId: target.id,
      createdById: creator.id,
      revokedAt: new Date('2026-06-02T12:00:00.000Z'),
      revokedById: revoker.id,
    })
    const withoutActorsId = await insertTestReportAbusePenalty({
      userId: target.id,
      createdById: null as unknown as string,
    })

    const list = await getReportAbusePenalties({ userId: target.id })
    expect(list.results.find(row => row.id === withActorsId)).toMatchObject({
      user_username: null,
      user_display_name: null,
      user_is_deleted: false,
      creator_username: null,
      creator_display_name: null,
      creator_is_deleted: false,
      revoker_username: null,
      revoker_display_name: null,
      revoker_is_deleted: false,
    })
    expect(list.results.find(row => row.id === withoutActorsId)).toMatchObject({
      created_by_id: null,
      creator_is_deleted: null,
      revoked_by_id: null,
      revoker_is_deleted: null,
    })
    expect(await getReportAbusePenaltyByIdFromPrimary(withoutActorsId)).toMatchObject({
      user_is_deleted: false,
      creator_is_deleted: null,
      revoker_is_deleted: null,
    })
  })

  it('reports true for soft-deleted target, creator, and revoker', async () => {
    const target = await createTestUser()
    const creator = await createTestUser({ administrator: true })
    const revoker = await createTestUser({ administrator: true })
    const penaltyId = await insertTestReportAbusePenalty({
      userId: target.id,
      createdById: creator.id,
      revokedAt: new Date('2026-06-02T12:00:00.000Z'),
      revokedById: revoker.id,
    })
    await softDeleteUser(target.id)
    await softDeleteUser(creator.id)
    await softDeleteUser(revoker.id)

    const expected = {
      id: penaltyId,
      user_username: null,
      user_display_name: null,
      user_is_deleted: true,
      creator_username: null,
      creator_display_name: null,
      creator_is_deleted: true,
      revoker_username: null,
      revoker_display_name: null,
      revoker_is_deleted: true,
    }
    const list = await getReportAbusePenalties({ userId: target.id })
    expect(list.results.find(row => row.id === penaltyId)).toMatchObject(expected)
    expect(await getReportAbusePenaltyByIdFromPrimary(penaltyId)).toMatchObject(expected)
  })

  it('distinguishes named, unnamed, and deleted targets in annual due reviews and review responses', async () => {
    const staff = await createTestUser({ administrator: true })
    const named = await createTestUser()
    const unnamed = await createTestUser({ noUsername: true })
    const deleted = await createTestUser()
    const prefix = uniqueReviewPrefix(named.id)
    const after = encodeScopedPreciseTimestampCursor(
      `${prefix}000Z`,
      named.id,
      'report-integrity:penalty-reviews:due:asc',
    )

    const namedId = await insertTestReportAbusePenalty({ userId: named.id, createdById: staff.id })
    const unnamedId = await insertTestReportAbusePenalty({
      userId: unnamed.id,
      createdById: staff.id,
    })
    const deletedId = await insertTestReportAbusePenalty({
      userId: deleted.id,
      createdById: staff.id,
    })
    await setTestReportAbusePenaltyReviewDueAt(namedId, `${prefix}001Z`)
    await setTestReportAbusePenaltyReviewDueAt(unnamedId, `${prefix}002Z`)
    await setTestReportAbusePenaltyReviewDueAt(deletedId, `${prefix}003Z`)
    await softDeleteUser(deleted.id)

    const page = await getReportAbusePenaltyReviewsDue({ after, limit: 3 })
    expect(page.results.find(row => row.id === namedId)).toMatchObject({
      user_username: named.username,
      user_is_deleted: false,
      creator_is_deleted: false,
    })
    expect(page.results.find(row => row.id === unnamedId)).toMatchObject({
      user_username: null,
      user_display_name: null,
      user_is_deleted: false,
      creator_is_deleted: false,
    })
    expect(page.results.find(row => row.id === deletedId)).toMatchObject({
      user_username: null,
      user_display_name: null,
      user_is_deleted: true,
      creator_is_deleted: false,
    })

    const reviewed = await reviewReportAbusePenalty(unnamedId, staff.id)
    expect(reviewed).toMatchObject({
      id: unnamedId,
      user_username: null,
      user_is_deleted: false,
      creator_is_deleted: false,
    })
  })
})
