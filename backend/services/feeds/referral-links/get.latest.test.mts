import { describe, expect, it } from 'vitest'
import { randomInt } from 'node:crypto'
import {
  createTestUser,
  createTestUrlWithHostname,
  followUser,
  insertTestReferralProgram,
  insertTestUserReferralProgramLink,
} from '@voucha/test-helpers'
import {
  createTestUserReferralProgramLinkIdAt,
  softDeleteReferralLink,
} from '@voucha/test-helpers/entities/referral-links'
import {
  disableReferralProgramByTopicId,
  enableReferralProgramByTopicId,
} from '@voucha/test-helpers/entities/referral-programs'
import { encodeCursor } from '@modules/pagination'
import { getMinUuidv7ForDate } from '@modules/utils/ids'
import { getUserReferralLink } from '@services/user-referral-program-links/get'
import { updateUserReferralLink } from '@services/user-referral-program-links/update'
import { getReferralLinksFeed } from './get.mts'

describe('referral feed latest eligible link', () => {
  it('tracks program changes for existing links and links added while disabled', async () => {
    const viewer = await createTestUser()
    const author = await createTestUser()
    await followUser(viewer, author)
    const referralProgramId = await insertTestReferralProgram({ createdById: author.id })
    const addLink = async (activatedAt: Date) =>
      insertTestUserReferralProgramLink({
        userId: author.id,
        referralProgramId,
        urlId: await createTestUrlWithHostname(),
        activatedAt,
      })
    const feed = () => getReferralLinksFeed(viewer, 'follow_users', { limit: 1 })
    const first = await addLink(new Date('2025-01-01'))
    expect((await feed()).results.map(row => row.id)).toEqual([first])
    const original = await getUserReferralLink(first)
    expect(original?.updated_at).toBeInstanceOf(Date)
    await disableReferralProgramByTopicId(referralProgramId)
    const latest = await addLink(new Date('2025-01-02'))
    const empty = await feed()
    expect(empty.results).toEqual([])
    expect(empty.page_info).toEqual({ has_next_page: false, start_cursor: null, end_cursor: null })
    await enableReferralProgramByTopicId(referralProgramId)
    expect((await getUserReferralLink(first))?.updated_at).toEqual(original?.updated_at)
    expect((await feed()).results.map(row => row.id)).toEqual([latest])
    const edited = await updateUserReferralLink(author, first, { label: 'Edited' })
    expect(edited?.updated_at).toBeInstanceOf(Date)
    expect(edited?.updated_at).not.toEqual(original?.updated_at)
  })

  it('orders representatives by activation before breaking ties by id', async () => {
    const viewer = await createTestUser()
    const author = await createTestUser()
    await followUser(viewer, author)
    const referralProgramId = await insertTestReferralProgram({ createdById: author.id })
    const instant = Date.UTC(1972, 0, 1) + randomInt(1, 1_000_000) * 100
    const ids = [0, 1, 2].map(offset =>
      createTestUserReferralProgramLinkIdAt(new Date(instant + offset)),
    )
    for (const [index, id] of ids.entries()) {
      await insertTestUserReferralProgramLink({
        id,
        userId: author.id,
        referralProgramId,
        urlId: await createTestUrlWithHostname(),
        activatedAt: new Date(instant - (index === 2 ? 10_000 : 0)),
      })
    }

    const page = await getReferralLinksFeed(viewer, 'follow_users', {
      limit: 1,
      after: encodeCursor({ id: createTestUserReferralProgramLinkIdAt(new Date(instant + 3)) }),
    })
    expect(page.results.map(row => row.id)).toEqual([ids[1]])
    expect(page.page_info.has_next_page).toBe(false)
    expect(page.page_info.end_cursor).toBeNull()
  })

  it('ignores newer hidden children and deleted links when choosing the representative', async () => {
    const viewer = await createTestUser()
    const author = await createTestUser()
    await followUser(viewer, author)
    const referralProgramId = await insertTestReferralProgram({ createdById: author.id })
    const instant = Date.UTC(1972, 0, 1) + randomInt(1, 1_000_000) * 100
    const parent = await insertTestUserReferralProgramLink({
      id: createTestUserReferralProgramLinkIdAt(new Date(instant)),
      userId: author.id,
      referralProgramId,
      urlId: await createTestUrlWithHostname(),
      activatedAt: new Date(instant),
    })
    // An owner without Plus/Pro cannot expose this newer child.
    await insertTestUserReferralProgramLink({
      id: createTestUserReferralProgramLinkIdAt(new Date(instant + 1)),
      userId: author.id,
      referralProgramId,
      urlId: await createTestUrlWithHostname(),
      parentLinkId: parent,
      activatedAt: new Date(instant + 1),
    })
    const deleted = await insertTestUserReferralProgramLink({
      id: createTestUserReferralProgramLinkIdAt(new Date(instant + 2)),
      userId: author.id,
      referralProgramId,
      urlId: await createTestUrlWithHostname(),
      activatedAt: new Date(instant + 2),
    })
    await softDeleteReferralLink(deleted)

    const first = await getReferralLinksFeed(viewer, 'follow_users', {
      limit: 1,
      after: encodeCursor({ id: createTestUserReferralProgramLinkIdAt(new Date(instant + 3)) }),
    })
    expect(first.results.map(row => row.id)).toEqual([parent])
    const terminal = await getReferralLinksFeed(viewer, 'follow_users', {
      limit: 1,
      after: encodeCursor({ id: getMinUuidv7ForDate(new Date(0)) }),
    })
    expect(terminal.results).toEqual([])
    expect(terminal.page_info).toEqual({
      has_next_page: false,
      start_cursor: null,
      end_cursor: null,
    })
  })
})
