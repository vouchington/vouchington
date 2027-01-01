import { describe, expect, it } from 'vitest'
import {
  createTestUser,
  insertPendingTestImage,
  insertTestPost,
  insertTestPostImage,
  softDeleteUser,
} from '@voucha/test-helpers'
import { softDeleteTestImage } from '@voucha/test-helpers/entities/image-storage-fixtures'
import {
  insertTestImageForStaydownSha256,
  readCopyrightStaydownEntries,
  readCopyrightStaydownMatches,
  readImageSha256ForStaydownTest,
  readStaffStaydownMatchesForTest,
  setCopyrightStaydownBackfillStateForTest,
  setCopyrightStaydownMatchesPerceptualForTest,
} from '@voucha/test-helpers/data-stores/psql/copyright-staydown'
import { createRestrictedStaydownCase } from '@voucha/test-helpers/services/copyright-notices/staydown-fixture'
import {
  backfillCopyrightStaydownExactMatchesPage,
  searchPendingStaydownBackfillEntryIds,
} from './staydown-backfill.mts'
import { cleanupSoftDeletedUser } from '../data-retention/cleanup-soft-deleted-user.mts'
import { recordCopyrightStaydownExactMatch } from './staydown-matches.mts'
import { reviewCopyrightStaydownMatch } from './staydown-review.mts'

describe('copyright staydown exact-copy backfill', () => {
  it('pages through earlier copies, skips deleted/incomplete rows, and never self-alerts', async () => {
    const staydownCase = await createRestrictedStaydownCase()
    const [entry] = await readCopyrightStaydownEntries(staydownCase.noticeId)
    if (!entry) throw new Error('expected staydown entry')
    const sha = await readImageSha256ForStaydownTest(staydownCase.imageIds[0]!)

    const [u1, u2, u3, deletedUser, pendingUser] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser(),
      createTestUser(),
      createTestUser(),
    ])
    const copy1 = await insertTestImageForStaydownSha256(u1.id, sha)
    const copy2 = await insertTestImageForStaydownSha256(u2.id, sha)
    const copy3 = await insertTestImageForStaydownSha256(u3.id, sha)
    const deletedCopy = await insertTestImageForStaydownSha256(deletedUser.id, sha)
    await softDeleteTestImage(deletedCopy)
    await insertPendingTestImage(pendingUser.id)

    const pending = await searchPendingStaydownBackfillEntryIds({ ids: [entry.id], limit: 10 })
    expect(pending.results).toEqual([entry.id])

    const first = await backfillCopyrightStaydownExactMatchesPage(entry.id, 2)
    expect(first.hasMore).toBe(true)

    const [afterFirst] = await readCopyrightStaydownEntries(staydownCase.noticeId)
    expect(afterFirst?.exact_backfill_asset_cursor).toBeTruthy()
    expect(afterFirst?.exact_backfill_completed_at).toBeNull()

    let hasMore = first.hasMore
    while (hasMore) {
      hasMore = (await backfillCopyrightStaydownExactMatchesPage(entry.id, 2)).hasMore
    }

    const [done] = await readCopyrightStaydownEntries(staydownCase.noticeId)
    expect(done?.exact_backfill_completed_at).toBeInstanceOf(Date)
    await expect(backfillCopyrightStaydownExactMatchesPage(entry.id, 2)).resolves.toEqual({
      inserted: 0,
      hasMore: false,
    })

    const matches = await readCopyrightStaydownMatches(staydownCase.noticeId)
    expect(matches.map(m => m.image_id).toSorted()).toEqual([copy1, copy2, copy3].toSorted())
    expect(matches.some(m => m.image_id === staydownCase.imageIds[0])).toBe(false)
    expect(matches.some(m => m.image_id === deletedCopy)).toBe(false)

    // Reviewing a match and re-running backfill must not reopen it.
    await reviewCopyrightStaydownMatch({
      noticeId: staydownCase.noticeId,
      matchId: matches[0]!.id,
      actorUserId: staydownCase.moderator.id,
    })
    await setCopyrightStaydownBackfillStateForTest({
      entryId: entry.id,
      cursor: null,
      completedAt: null,
    })
    await backfillCopyrightStaydownExactMatchesPage(entry.id, 10)
    const afterReplay = await readCopyrightStaydownMatches(staydownCase.noticeId)
    expect(afterReplay.find(m => m.id === matches[0]!.id)?.reviewed_at).toBeInstanceOf(Date)
  })

  it('alerts for the confirmed image when it has another live placement not in the same case', async () => {
    const staydownCase = await createRestrictedStaydownCase()
    const [entry] = await readCopyrightStaydownEntries(staydownCase.noticeId)
    const owner = await createTestUser()
    const secondPost = await insertTestPost({
      title: `Second post ${crypto.randomUUID()}`,
      slug: `second-post-${crypto.randomUUID()}`,
      createdById: owner.id,
      markdown: 'Reuses the confirmed image record.',
    })
    await insertTestPostImage({ postId: secondPost, imageId: staydownCase.imageIds[0]! })

    await backfillCopyrightStaydownExactMatchesPage(entry!.id, 20)
    const matches = await readCopyrightStaydownMatches(staydownCase.noticeId)
    expect(matches).toEqual([
      expect.objectContaining({
        image_id: staydownCase.imageIds[0]!,
        match_kind: 'exact',
      }),
    ])
  })

  it('alerts for a copy uploaded by a soft-deleted account and keeps separate cases independent', async () => {
    const caseA = await createRestrictedStaydownCase()
    const caseB = await createRestrictedStaydownCase()
    const sha = await readImageSha256ForStaydownTest(caseA.imageIds[0]!)
    const uploader = await createTestUser()
    const copy = await insertTestImageForStaydownSha256(uploader.id, sha)
    await softDeleteUser(uploader.id)

    const [entryA] = await readCopyrightStaydownEntries(caseA.noticeId)
    const [entryB] = await readCopyrightStaydownEntries(caseB.noticeId)
    await backfillCopyrightStaydownExactMatchesPage(entryA!.id, 20)
    await backfillCopyrightStaydownExactMatchesPage(entryB!.id, 20)

    const matchesA = await readCopyrightStaydownMatches(caseA.noticeId)
    const matchesB = await readCopyrightStaydownMatches(caseB.noticeId)
    expect(matchesA.some(m => m.image_id === copy && m.uploaded_by_id === uploader.id)).toBe(true)
    expect(matchesB.some(m => m.image_id === copy)).toBe(false)
  })

  it('keeps the alert and renders Deleted user after the uploader is hard-purged', async () => {
    const staydownCase = await createRestrictedStaydownCase()
    const [entry] = await readCopyrightStaydownEntries(staydownCase.noticeId)
    const sha = await readImageSha256ForStaydownTest(staydownCase.imageIds[0]!)
    const uploader = await createTestUser()
    const copy = await insertTestImageForStaydownSha256(uploader.id, sha)

    await backfillCopyrightStaydownExactMatchesPage(entry!.id, 20)
    await softDeleteUser(uploader.id)
    const cutoff = new Date(Date.now() + 60_000)
    let purge = await cleanupSoftDeletedUser(uploader.id, cutoff)
    for (let page = 0; purge.hasMore && page < 10; page++) {
      purge = await cleanupSoftDeletedUser(uploader.id, cutoff)
    }
    expect(purge).toMatchObject({ deleted: 1, hasMore: false })

    const matches = await readCopyrightStaydownMatches(staydownCase.noticeId)
    expect(matches).toEqual([
      expect.objectContaining({ image_id: copy, uploaded_by_id: uploader.id, match_kind: 'exact' }),
    ])
    const staffMatches = await readStaffStaydownMatchesForTest(staydownCase.noticeId)
    expect(staffMatches).toEqual([
      expect.objectContaining({
        image_id: copy,
        uploaded_by_id: uploader.id,
        uploaded_by_username: null,
        uploaded_by_is_deleted: true,
      }),
    ])
  })

  it('turns a copy first recorded as similar-looking into an exact match and keeps its review', async () => {
    const staydownCase = await createRestrictedStaydownCase()
    const [entry] = await readCopyrightStaydownEntries(staydownCase.noticeId)
    if (!entry) throw new Error('expected staydown entry')
    const sha = await readImageSha256ForStaydownTest(staydownCase.imageIds[0]!)
    const uploader = await createTestUser()
    const copy = await insertTestImageForStaydownSha256(uploader.id, sha)
    await recordCopyrightStaydownExactMatch({ imageId: copy })
    const [match] = await readCopyrightStaydownMatches(staydownCase.noticeId)

    await setCopyrightStaydownMatchesPerceptualForTest(copy)
    await expect(recordCopyrightStaydownExactMatch({ imageId: copy })).resolves.toBe(1)
    await expect(recordCopyrightStaydownExactMatch({ imageId: copy })).resolves.toBe(0)
    const exact = { id: match!.id, match_kind: 'exact', hamming_distance: 0 }
    expect(await readCopyrightStaydownMatches(staydownCase.noticeId)).toEqual([
      expect.objectContaining({ ...exact, reviewed_at: null }),
    ])

    await reviewCopyrightStaydownMatch({
      noticeId: staydownCase.noticeId,
      matchId: match!.id,
      actorUserId: staydownCase.moderator.id,
    })
    await setCopyrightStaydownMatchesPerceptualForTest(copy)
    await backfillCopyrightStaydownExactMatchesPage(entry.id, 10)
    expect(await readCopyrightStaydownMatches(staydownCase.noticeId)).toEqual([
      expect.objectContaining({ ...exact, reviewed_at: expect.any(Date) }),
    ])
  })
})
